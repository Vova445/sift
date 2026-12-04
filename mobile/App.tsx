import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, SafeAreaView, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStoreModule from 'expo-secure-store';
import * as NavigationBar from 'expo-navigation-bar';
import Svg, { Circle as SvgCircle, Defs, Line as SvgLine, LinearGradient as SvgLinearGradient, Path as SvgPath, Stop as SvgStop } from 'react-native-svg';
import { getRandomBytes } from 'expo-crypto';
import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { ArrowRight, ArrowUpRight, Banknote, CalendarDays, Check, CircleHelp, Clock3, FileClock, Globe2, History, House, Mail, PencilLine, RefreshCw, ScanSearch, Search, Settings2, ShieldCheck, Sparkles, TimerReset, UserRound, WalletCards } from 'lucide-react-native';
import SubscriptionHub from './SubscriptionHub';
import MockBankingHub from './MockBankingHub';
import RecurringInsights from './RecurringInsights';
import CustomDialog from './CustomDialog';
import { overviewSourceStyles } from './overviewSourceStyles';
import { presentDialog, registerDialogPresenter, type DialogRequest } from './dialogs';

type Finding = { title: string; summary: string; evidence?: string; sourceUrl?: string; severity?: 'good' | 'medium' | 'high'; confidence?: 'high' | 'medium' | 'low' };
type Report = { id: string; url: string; host: string; title: string; score: number; prices: string[]; findings: Finding[]; unknowns?: Finding[]; verdict: string; wordCount?: number; checkedAt?: string; lockedCount?: number; decision?: 'buy' | 'wait' | 'close' };
type HistoryItem = { id: string; createdAt: string; result: Report };
type Access = { plan: 'free' | 'one' | 'pro'; credits: number; used: number; limit: number };
type User = { id: string; email: string; emailVerified: boolean };
type PlannerItem = { id: string; scan_id: string; status: 'considering' | 'bought' | 'rejected'; note: string; review_at: string | null; title: string; url: string; score: number };
type RadarItem = { id: string; service_name: string; amount_minor: number; currency: string; next_charge_date: string; source_count: number };
type RadarState = { configured: boolean; address: string | null; addressEnabled: boolean; items: RadarItem[]; receiptSummary: Record<string, number>; remindersEnabled: boolean; reminderConfigured: boolean; rawEmailStorage: 'never'; metadataRetentionDays: number };
type SavingsEntry = { id: string; outcome: 'not_bought' | 'canceled' | 'refunded'; amountMinor: number; confirmedAt: string; title: string; url: string };
type SavingsData = { entries: SavingsEntry[]; summary: { monthMinor: number; yearMinor: number; entryCount: number; currency: string } };
type Tab = 'home' | 'scan' | 'history' | 'planner' | 'savings' | 'subscriptions' | 'banking' | 'insights' | 'settings' | 'pro';
type SuggestedSubscription={id:string;name:string;amount:number;currency:string;cycle:'weekly'|'monthly'|'quarterly'|'yearly';nextDate:string;enableReminder:boolean};
const KEY_DEVICE = 'sift.mobile.deviceId';
const KEY_API = 'sift.mobile.apiBase';
const KEY_SESSION = 'sift.mobile.session';
const KEY_REGION = 'sift.mobile.region';
const KEY_LOCALE = 'sift.mobile.locale';
const STORE_ENTITLEMENT = 'sift_pro';
const PASSWORD_ITERATIONS = 310000;
const PRODUCTION_API = 'https://sift-app.sift-vova445.workers.dev';
const PREVIEW_API = 'https://sift-app-preview.sift-vova445.workers.dev';
const DEFAULT_API = __DEV__ ? PREVIEW_API : PRODUCTION_API;
const TRUSTED_API_ORIGINS = new Set([new URL(PRODUCTION_API).origin, new URL(PREVIEW_API).origin]);
const TRUSTED_API_ORIGIN = new URL(PRODUCTION_API).origin;
function configuredApi(savedApi: string | null) {
  const saved = cleanBase(savedApi || '');
  // The production history endpoint currently returns a Cloudflare 404. Keep
  // development builds usable on the healthy preview API without changing release builds.
  return __DEV__ && (!saved || saved === PRODUCTION_API) ? PREVIEW_API : saved;
}
const SecureStore = Platform.OS === 'web' ? null : SecureStoreModule;
const colors = { ink: '#172014', muted: '#697365', green: '#b9f353', paper: '#f7f8f4', line: '#e4e9df', white: '#fff', red: '#b44638', amber: '#9a650d' };
const REGIONS = [
  { code: 'UA', name: 'Україна', currency: 'UAH', locale: 'uk-UA' }, { code: 'US', name: 'United States', currency: 'USD', locale: 'en-US' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', locale: 'en-GB' }, { code: 'PL', name: 'Polska', currency: 'PLN', locale: 'pl-PL' },
  { code: 'DE', name: 'Deutschland', currency: 'EUR', locale: 'de-DE' }, { code: 'FR', name: 'France', currency: 'EUR', locale: 'fr-FR' },
  { code: 'ES', name: 'España', currency: 'EUR', locale: 'es-ES' }, { code: 'CA', name: 'Canada', currency: 'CAD', locale: 'en-CA' },
  { code: 'AU', name: 'Australia', currency: 'AUD', locale: 'en-AU' }, { code: 'JP', name: '日本', currency: 'JPY', locale: 'ja-JP' },
];
function currencyDivisor(currency: string) { try { return 10 ** (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2); } catch { return 100; } }
function money(amountMinor: number, currency: string, locale: string) { const divisor = currencyDivisor(currency); return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amountMinor / divisor); }

function RegionSettings({ region, locale, onRegion, onLocale }: { region: string; locale: string; onRegion: (code: string) => void; onLocale: (value: string) => void }) {
  const selected = REGIONS.find(item => item.code === region) || REGIONS[0]!;
  const [regionsOpen, setRegionsOpen] = useState(false);
  const localeOptions = [{ code: 'uk-UA', label: 'Українська' }, { code: 'en-US', label: 'English (US)' }, { code: 'en-GB', label: 'English (UK)' }, { code: 'pl-PL', label: 'Polski' }, { code: 'de-DE', label: 'Deutsch' }, { code: 'fr-FR', label: 'Français' }, { code: 'es-ES', label: 'Español' }, { code: 'ja-JP', label: '日本語' }];
  return <View style={regionStyles.card}>
    <View style={regionStyles.header}><View style={regionStyles.headerIcon}><Globe2 size={18} color="#5e8b1c"/></View><View style={{ flex: 1 }}><Text style={regionStyles.headerTitle}>Регіон і формат</Text><Text style={regionStyles.headerNote}>Валюта, дати та вигляд чисел — в одному місці</Text></View></View>
    <Text style={regionStyles.label}>КРАЇНА ТА ОСНОВНА ВАЛЮТА</Text>
    <Pressable style={regionStyles.selectedCountry} onPress={() => setRegionsOpen(value => !value)} accessibilityRole="button" accessibilityLabel="Змінити країну">
      <Text style={regionStyles.selectedCode}>{selected.code}</Text><View style={{ flex: 1 }}><Text style={regionStyles.selectedName}>{selected.name}</Text><Text style={regionStyles.selectedCurrency}>Основна валюта · {selected.currency}</Text></View><Text style={regionStyles.chevron}>{regionsOpen ? '−' : '+'}</Text>
    </Pressable>
    {regionsOpen && <View style={regionStyles.grid}>{REGIONS.map(item => <Pressable key={item.code} onPress={() => { onRegion(item.code); onLocale(item.locale); setRegionsOpen(false); }} style={[regionStyles.option, region === item.code && regionStyles.selected]}><Text style={[regionStyles.code, region === item.code && regionStyles.codeSelected]}>{item.code}</Text><Text numberOfLines={1} style={regionStyles.name}>{item.name}</Text></Pressable>)}</View>}
    <View style={regionStyles.separator}/>
    <View style={regionStyles.localeHeading}><View><Text style={regionStyles.label}>ФОРМАТ ДАТ І ЧИСЕЛ</Text><Text style={regionStyles.localeCurrent}>Приклад для «{locale}»</Text></View><Text style={regionStyles.exampleValue}>{new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(1234.5)}</Text></View>
    <View style={regionStyles.localeRow}>{localeOptions.map(item => <Pressable key={item.code} onPress={() => onLocale(item.code)} style={[regionStyles.localeOption, locale === item.code && regionStyles.selected]}><Text style={[regionStyles.localeText, locale === item.code && regionStyles.codeSelected]}>{item.label}</Text></Pressable>)}</View>
    <Text style={regionStyles.note}>Це змінює лише формати й валюту за замовчуванням. Мова інтерфейсу застосунку поки українська; суми зберігаються у валюті кожної підписки.</Text>
  </View>;
}

function makeId() { return `sift-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`; }
function cleanBase(value: string) { return value.trim().replace(/\/+$/, ''); }
async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    const body = await response.text();
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error('Сервер не відповів вчасно. Перевірте інтернет і повторіть спробу.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
function localDateKey(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function localDateKeyAfter(days: number) { const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() + days); return localDateKey(date); }
const encoder = new TextEncoder();
function toHex(bytes: Uint8Array) { return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join(''); }
function toBase64Url(bytes: Uint8Array) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    result += alphabet[a >> 2] + alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) result += alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) result += alphabet[c & 63];
  }
  return result;
}
async function deriveVerifier(password: string, salt: string, iterations: number) {
  // PBKDF2 is intentionally expensive. Use the async implementation so the
  // Expo Go JS thread can keep rendering and responding while credentials are derived.
  return pbkdf2Async(sha256, encoder.encode(password), encoder.encode(salt), { c: iterations, dkLen: 32, asyncTick: 2048 });
}
async function getSessionCookie() { return SecureStore ? SecureStore.getItemAsync(KEY_SESSION) : null; }
async function storeSessionCookie(value: string) { if (SecureStore) await SecureStore.setItemAsync(KEY_SESSION, value); }
async function clearSessionCookie() { if (SecureStore) await SecureStore.deleteItemAsync(KEY_SESSION); }

function SavingsPanel({ user, data, busy, error, locale, onLogin, onRetry, onScan }: { user: User | null; data: SavingsData | null; busy: boolean; error: string; locale: string; onLogin: () => void; onRetry: () => void; onScan: () => void }) {
  const [filter, setFilter] = useState<'all' | SavingsEntry['outcome']>('all');
  const entries = data?.entries || [];
  const visibleEntries = filter === 'all' ? entries : entries.filter(entry => entry.outcome === filter);
  const outcomes = [
    { key: 'not_bought' as const, title: 'Не придбано', amount: entries.filter(entry => entry.outcome === 'not_bought').reduce((sum, entry) => sum + entry.amountMinor, 0), icon: '↗', color: colors.green },
    { key: 'canceled' as const, title: 'Скасовано', amount: entries.filter(entry => entry.outcome === 'canceled').reduce((sum, entry) => sum + entry.amountMinor, 0), icon: '✓', color: '#9cbd68' },
    { key: 'refunded' as const, title: 'Повернення', amount: entries.filter(entry => entry.outcome === 'refunded').reduce((sum, entry) => sum + entry.amountMinor, 0), icon: '↩', color: '#d8e6c1' },
  ];
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, index) => new Date(Date.UTC(now.getFullYear(), now.getMonth() - 5 + index, 1, 12)));
  const monthTotals = months.map(month => entries.filter(entry => {
    const date = new Date(entry.confirmedAt);
    return date.getUTCFullYear() === month.getUTCFullYear() && date.getUTCMonth() === month.getUTCMonth();
  }).reduce((sum, entry) => sum + entry.amountMinor, 0));
  const maxMonthTotal = Math.max(0, ...monthTotals);
  const periodTotal = monthTotals.reduce((sum, value) => sum + value, 0);
  const outcomesTotal = outcomes.reduce((sum, outcome) => sum + outcome.amount, 0);
  const chartPoints = monthTotals.map((value, index) => ({ x: 14 + index * (292 / Math.max(1, monthTotals.length - 1)), y: 101 - (maxMonthTotal ? value / maxMonthTotal * 67 : 0) }));
  const chartLinePath = chartPoints.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = chartPoints[index - 1];
    const third = (point.x - previous.x) / 3;
    return `${path} C ${previous.x + third} ${previous.y}, ${point.x - third} ${point.y}, ${point.x} ${point.y}`;
  }, '');
  const chartAreaPath = chartPoints.length ? `${chartLinePath} L ${chartPoints[chartPoints.length - 1].x} 111 L ${chartPoints[0].x} 111 Z` : '';
  const outcomeTitle = (value: SavingsEntry['outcome']) => value === 'not_bought' ? 'Не придбано' : value === 'canceled' ? 'Підписку скасовано' : 'Повернення коштів';
  const entryName = (entry: SavingsEntry) => { try { return entry.title || new URL(entry.url).hostname; } catch { return entry.title || 'Рішення B4Bill'; } };
  return <>
    <View style={s.eyebrow}><View style={s.liveDot}/><Text style={s.eyebrowText}>ВАШІ ПІДТВЕРДЖЕНІ РЕЗУЛЬТАТИ</Text></View>
    <Text style={s.heading}>Збережене</Text>
    <Text style={s.intro}>Рішення, які вже перетворилися на реальну економію.</Text>
    {!user ? <View style={s.gateCard}><Text style={s.gateTitle}>Увійдіть, щоб переглядати заощадження</Text><Text style={s.gateBody}>Ваші підтверджені результати зберігаються в акаунті B4Bill.</Text><Pressable style={s.gateButton} onPress={onLogin}><Text style={s.gateButtonText}>Перейти до входу</Text></Pressable></View> : busy && !data ? <View style={s.loadingCard}><ActivityIndicator color={colors.ink}/><Text style={s.loadingText}>Завантажуємо ваші заощадження…</Text></View> : data && <>
      <View style={t.savingsHero}>
        <View style={t.savingsHeroTop}><View style={t.savingsLive}><View style={t.savingsLiveDot}/><Text style={t.savingsLiveText}>ПІДТВЕРДЖЕНА ЕКОНОМІЯ</Text></View><View style={t.savingsHeroIcon}><Sparkles size={17} color={colors.green}/></View></View>
        <Text style={t.savingsHeroLabel}>ЦЬОГО МІСЯЦЯ</Text>
        <Text style={t.savingsHeroValue}>{money(data.summary.monthMinor, data.summary.currency, locale)}</Text>
        <View style={t.savingsHeroFooter}><Text style={t.savingsHeroNote}>{data.summary.entryCount} зафіксованих {data.summary.entryCount === 1 ? 'рішень' : 'рішень'}</Text><View style={t.savingsYearPill}><Text style={t.savingsYearLabel}>ЗА РІК</Text><Text style={t.savingsYearValue}>{money(data.summary.yearMinor, data.summary.currency, locale)}</Text></View></View>
      </View>

      <View style={t.savingsChartCard}>
        <View style={t.savingsCardHeader}><View><Text style={t.savingsCardTitle}>Динаміка заощаджень</Text><Text style={t.savingsCardSubtitle}>Ваш темп за останні пів року</Text></View><View style={t.savingsChartBadge}><Text style={t.savingsChartBadgeText}>6 МІСЯЦІВ</Text></View></View>
        <View style={t.savingsPeriodSummary}><View><Text style={t.savingsPeriodLabel}>РАЗОМ ЗА ПЕРІОД</Text><Text style={t.savingsPeriodValue}>{money(periodTotal, data.summary.currency, locale)}</Text></View><View style={t.savingsPeriodMark}><Sparkles size={16} color="#5e8b1c"/></View></View>
        {entries.length ? <View style={t.savingsChartWrap}>
          <Svg width="100%" height={139} viewBox="0 0 320 122" preserveAspectRatio="none" accessibilityLabel="Графік заощаджень за останні шість місяців">
            <Defs><SvgLinearGradient id="savingsAreaFill" x1="0" y1="0" x2="0" y2="1"><SvgStop offset="0" stopColor="#b9f353" stopOpacity="0.35"/><SvgStop offset="1" stopColor="#b9f353" stopOpacity="0.02"/></SvgLinearGradient></Defs>
            {[35, 68, 101].map(y => <SvgLine key={y} x1="8" x2="312" y1={y} y2={y} stroke="#edf0e9" strokeWidth="1" strokeDasharray="3 5"/>)}
            <SvgPath d={chartAreaPath} fill="url(#savingsAreaFill)"/>
            <SvgPath d={chartLinePath} fill="none" stroke="#7ca63a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
            {chartPoints.map((point, index) => <SvgCircle key={index} cx={point.x} cy={point.y} r={index === chartPoints.length - 1 ? 5 : 3.5} fill={index === chartPoints.length - 1 ? colors.green : colors.white} stroke="#6f9637" strokeWidth="2"/>)}
          </Svg>
          <View style={t.savingsChartLabels}>{months.map((month, index) => { const current = index === months.length - 1; return <View key={`${month.getUTCFullYear()}-${month.getUTCMonth()}`} style={t.savingsChartLabelCell}><Text style={[t.savingsMonthLabel, current && t.savingsMonthCurrent]}>{month.toLocaleDateString(locale, { month: 'short', timeZone: 'UTC' }).replace('.', '')}</Text>{current && <View style={t.savingsCurrentMonthDot}/>}</View>; })}</View>
        </View> : <View style={t.savingsChartEmpty}><Text style={t.savingsChartEmptyTitle}>Графік з’явиться після першого результату</Text><Text style={t.savingsChartEmptyText}>Зафіксуйте рішення у звіті — і побачите динаміку тут.</Text></View>}
      </View>

      {entries.length > 0 && <>
        <View style={s.sectionHeading}><View><Text style={s.sectionTitle}>Звідки економія</Text><Text style={t.savingsBreakdownCaption}>Результат кожного вашого рішення</Text></View><Text style={s.sectionKicker}>{entries.length} РІШЕНЬ</Text></View>
        <View style={t.savingsBreakdownCard}>
          <View style={t.savingsBreakdownTop}><View><Text style={t.savingsBreakdownEyebrow}>ПІДТВЕРДЖЕНО ЗА РІШЕННЯМИ</Text><Text style={t.savingsBreakdownTotal}>{money(outcomesTotal, data.summary.currency, locale)}</Text></View><View style={t.savingsBreakdownIcon}><Sparkles size={16} color="#5e8b1c"/></View></View>
          <View style={t.savingsStack}>{outcomes.filter(outcome => outcome.amount > 0).map(outcome => <View key={outcome.key} style={[t.savingsStackSegment, { flex: outcome.amount, backgroundColor: outcome.color }]}/>)}</View>
          <View style={t.savingsOutcomeList}>{outcomes.map(outcome => {
            const count = entries.filter(entry => entry.outcome === outcome.key).length;
            const share = outcomesTotal ? Math.round(outcome.amount / outcomesTotal * 100) : 0;
            return <View key={outcome.key} style={t.savingsOutcomeRow}>
              <View style={[t.savingsOutcomeDot, { backgroundColor: outcome.color }]}/>
              <View style={s.flex}><Text style={t.savingsBreakdownTitle}>{outcome.title}</Text><Text style={t.savingsBreakdownCount}>{count} {count === 1 ? 'результат' : 'результати'}</Text></View>
              <View style={t.savingsOutcomeValue}><Text style={t.savingsOutcomeShare}>{share}%</Text><Text style={t.savingsBreakdownAmount}>{money(outcome.amount, data.summary.currency, locale)}</Text></View>
            </View>;
          })}</View>
        </View>
      </>}

      <View style={t.savingsRecordsHeader}><View><Text style={s.sectionTitle}>Історія рішень</Text><Text style={t.savingsRecordsSubtitle}>Кожен запис підтверджений вами</Text></View><Text style={s.sectionKicker}>{visibleEntries.length} / {entries.length}</Text></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={t.savingsFilters}>
        {([{ key: 'all', label: 'Усі' }, { key: 'not_bought', label: 'Не придбано' }, { key: 'canceled', label: 'Скасовано' }, { key: 'refunded', label: 'Повернення' }] as const).map(option => <Pressable key={option.key} onPress={() => setFilter(option.key)} style={[t.savingsFilter, filter === option.key && t.savingsFilterActive]}><Text style={[t.savingsFilterText, filter === option.key && t.savingsFilterTextActive]}>{option.label}</Text></Pressable>)}
      </ScrollView>
      {visibleEntries.length ? visibleEntries.map(entry => <View key={entry.id} style={t.savingsRow}><View style={t.savingsIcon}><Banknote size={17} color="#5c871d"/></View><View style={s.flex}><Text style={t.savingsEntryName} numberOfLines={1}>{entryName(entry)}</Text><Text style={s.sourceBody}>{outcomeTitle(entry.outcome)} · {new Date(entry.confirmedAt).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}</Text></View><Text style={t.savingsAmount}>{money(entry.amountMinor, data.summary.currency, locale)}</Text></View>) : entries.length ? <View style={t.savingsNoFilter}><Text style={t.savingsNoFilterTitle}>У цій категорії ще немає записів</Text><Text style={t.savingsNoFilterText}>Оберіть інший фільтр або перегляньте всі результати.</Text></View> : <View style={t.savingsStartCard}><View style={t.savingsStartTop}><View style={t.savingsStartIcon}><ScanSearch size={22} color={colors.ink}/></View><View style={t.savingsStartBadge}><Text style={t.savingsStartBadgeText}>ВАШ НАСТУПНИЙ КРОК</Text></View></View><Text style={t.savingsStartTitle}>Знайдіть умови, які можна покращити</Text><Text style={t.savingsStartText}>Перевірте сторінку сервісу перед оплатою. Якщо вирішите відмовитися, скасувати підписку чи оформити повернення — збережіть результат тут.</Text><Pressable style={t.savingsStartButton} onPress={onScan}><Text style={t.savingsStartButtonText}>Перевірити сервіс</Text><ArrowUpRight size={17} color={colors.ink}/></Pressable><Text style={t.savingsStartFootnote}>Безпечний огляд публічних умов · рішення завжди за вами</Text></View>}
      <View style={t.savingsInsight}><Sparkles size={16} color="#6b9828"/><Text style={t.savingsInsightText}>B4Bill рахує лише підтверджені суми. Це ваш особистий журнал рішень, а не оцінка банківського балансу.</Text></View>
    </>}
    {error ? <View style={s.errorBox}><Text style={s.errorText}>{error}</Text><Pressable onPress={onRetry}><Text style={s.link}>Спробувати ще раз</Text></Pressable></View> : null}
  </>;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [url, setUrl] = useState('');
  const [apiBase, setApiBase] = useState(DEFAULT_API);
  const [region, setRegion] = useState('UA');
  const [locale, setLocale] = useState('uk-UA');
  const [deviceId, setDeviceId] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [access, setAccess] = useState<Access | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [sessionCookie, setSessionCookie] = useState('');
  const [planner, setPlanner] = useState<PlannerItem[]>([]);
  const [radar, setRadar] = useState<RadarState | null>(null);
  const [suggestedSubscription,setSuggestedSubscription]=useState<SuggestedSubscription|null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const hideSystemNavigation = () => {
      void NavigationBar.setBehaviorAsync('overlay-swipe').catch(() => undefined);
      void NavigationBar.setVisibilityAsync('hidden').catch(() => undefined);
    };
    hideSystemNavigation();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') hideSystemNavigation(); });
    return () => subscription.remove();
  }, [tab]);
  useEffect(() => registerDialogPresenter(setDialog), []);
  const [gmailGuide, setGmailGuide] = useState(false);
  const [savings, setSavings] = useState<SavingsData | null>(null);
  const [savingsError, setSavingsError] = useState('');
  const [savingsBusy, setSavingsBusy] = useState(false);
  const [radarError, setRadarError] = useState('');
  const [radarBusy, setRadarBusy] = useState(false);
  const [editingRadarId, setEditingRadarId] = useState<string | null>(null);
  const [radarService, setRadarService] = useState('');
  const [radarAmount, setRadarAmount] = useState('');
  const [radarCurrency, setRadarCurrency] = useState('USD');
  const [radarDate, setRadarDate] = useState('');
  const [plannerError, setPlannerError] = useState('');
  const [plannerBusy, setPlannerBusy] = useState(false);
  const [plannerFilter, setPlannerFilter] = useState<'all' | 'active' | 'upcoming' | 'done'>('all');
  const [plannerSearch, setPlannerSearch] = useState('');
  const [editingPlannerId, setEditingPlannerId] = useState<string | null>(null);
  const [plannerNote, setPlannerNote] = useState('');
  const [plannerDate, setPlannerDate] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const revenueCatConfigured = useRef(false);
  const [storeConfigured, setStoreConfigured] = useState(false);
  const [storeConnected, setStoreConnected] = useState(false);
  const [storeBusy, setStoreBusy] = useState(false);
  const [storeError, setStoreError] = useState('');
  const [storeMessage, setStoreMessage] = useState('');
  const [storeProPackage, setStoreProPackage] = useState<PurchasesPackage | null>(null);
  const [storeHasPro, setStoreHasPro] = useState(false);
  const [acceptCheckoutTerms, setAcceptCheckoutTerms] = useState(false);
  const [acceptCheckoutPrivacy, setAcceptCheckoutPrivacy] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'strong' | 'mixed' | 'low'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void (async () => {
      const [savedId, savedApi, savedRegion, savedLocale] = await Promise.all([AsyncStorage.getItem(KEY_DEVICE), AsyncStorage.getItem(KEY_API), AsyncStorage.getItem(KEY_REGION), AsyncStorage.getItem(KEY_LOCALE)]);
      const savedCookie = await getSessionCookie();
      const id = savedId || makeId();
      setDeviceId(id);
      const apiUrl = configuredApi(savedApi);
      setApiBase(apiUrl);
      if (savedRegion && REGIONS.some(item => item.code === savedRegion)) setRegion(savedRegion);
      if (savedLocale) setLocale(savedLocale);
      if (savedCookie) {
        setSessionCookie(savedCookie);
        try {
          const base = apiUrl;
          if (TRUSTED_API_ORIGINS.has(new URL(base).origin)) {
            const response = await fetchWithTimeout(`${base}/api/auth/me`, { headers: { cookie: savedCookie } });
            const data = await response.json();
            if (response.ok && data.user) setUser(data.user);
            else if (response.status === 401) { await clearSessionCookie(); setSessionCookie(''); setAuthError('Сесія завершилася. Увійдіть знову, щоб продовжити.'); }
            else if (!response.ok) setAuthError(data.error || 'Не вдалося перевірити сесію. Повторіть спробу.');
          }
        } catch { /* Keep the secure session for a later online check. */ }
      }
      if (!savedId) await AsyncStorage.setItem(KEY_DEVICE, id);
      setLoaded(true);
      void loadHistory(apiUrl, id);
    })();
  }, []);

  useEffect(() => {
    if (!loaded || Platform.OS === 'web') return;
    let active = true;
    let listenerAttached = false;
    const updateFromCustomerInfo = (info: Awaited<ReturnType<typeof Purchases.getCustomerInfo>>) => {
      if (!active) return;
      const hasPro = Boolean(info.entitlements.active[STORE_ENTITLEMENT]);
      setStoreHasPro(hasPro);
      if (hasPro && user) void syncStoreSubscription();
    };
    const listener = (info: Awaited<ReturnType<typeof Purchases.getCustomerInfo>>) => updateFromCustomerInfo(info);
    void (async () => {
      const apiKey = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY : '';
      if (!apiKey?.trim()) { setStoreConfigured(false); setStoreConnected(false); setStoreProPackage(null); setStoreError(''); return; }
      try {
        if (!revenueCatConfigured.current) {
          Purchases.configure({ apiKey: apiKey.trim(), ...(user ? { appUserID: user.id } : {}) });
          revenueCatConfigured.current = true;
        }
        setStoreConfigured(true);
        const currentUserId = await Purchases.getAppUserID();
        if (user && currentUserId !== user.id) await Purchases.logIn(user.id);
        else if (!user && !currentUserId.startsWith('$RCAnonymousID:')) await Purchases.logOut();
        Purchases.addCustomerInfoUpdateListener(listener);
        listenerAttached = true;
        const [info, offerings] = await Promise.all([Purchases.getCustomerInfo(), Purchases.getOfferings()]);
        if (!active) return;
        setStoreConnected(true);
        updateFromCustomerInfo(info);
        const monthly = offerings.current?.availablePackages.find(item => item.packageType === Purchases.PACKAGE_TYPE.MONTHLY) || offerings.current?.availablePackages.find(item => item.product.productCategory === 'SUBSCRIPTION') || null;
        setStoreProPackage(monthly);
        if (!monthly && offerings.current) setStoreError('Не знайшли місячний B4Bill Pro у налаштованій пропозиції магазину.');
        else if (monthly) setStoreError('');
        if (user) await syncStoreSubscription();
      } catch (error) {
        if (active) setStoreError(error instanceof Error ? `Не вдалося під’єднати магазин: ${error.message}` : 'Не вдалося під’єднатися до магазину.');
      }
    })();
    return () => { active = false; if (listenerAttached) Purchases.removeCustomerInfoUpdateListener(listener); };
  }, [loaded, user?.id]);

  useEffect(() => {
    if (!loaded || !user || Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || !revenueCatConfigured.current) return;
      void (async () => {
        try {
          const info = await Purchases.getCustomerInfo();
          const hasPro = Boolean(info.entitlements.active[STORE_ENTITLEMENT]);
          setStoreHasPro(hasPro);
          await syncStoreSubscription();
        } catch { /* The next foreground or explicit restore will retry. */ }
      })();
    });
    return () => subscription.remove();
  }, [loaded, user?.id]);

  async function scan() {
    let parsed: URL;
    const input = url.trim();
    const normalizedUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(input) ? input : `https://${input}`;
    try { parsed = new URL(normalizedUrl); } catch { setError('Введіть адресу сайту, наприклад example.com/terms.'); return; }
    if (!['https:', 'http:'].includes(parsed.protocol)) { setError('Посилання має починатися з http:// або https://.'); return; }
    if (!parsed.hostname || !parsed.hostname.includes('.')) { setError('Перевірте адресу сайту й додайте домен, наприклад example.com.'); return; }
    setUrl(parsed.toString());
    setError(''); setBusy(true);
    try {
      const response = await apiFetch('/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: parsed.toString(), deviceId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не вдалося перевірити сторінку.');
      setReport(data as Report);
      if (data.access) setAccess(data.access);
      await loadHistory(cleanBase(apiBase), deviceId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не вдалося з’єднатися із B4Bill. Перевірте адресу сервера.'); }
    finally { setBusy(false); }
  }

  async function loadHistory(base = cleanBase(apiBase), id = deviceId) {
    setHistoryBusy(true); setHistoryError('');
    try {
      const response = await apiFetch(`/api/history?deviceId=${encodeURIComponent(id)}`, {}, base);
      const body = await response.text();
      let data: { error?: string; items?: HistoryItem[]; access?: Access };
      try { data = JSON.parse(body) as { error?: string; items?: HistoryItem[]; access?: Access }; }
      catch {
        if (!response.ok) throw new Error(`Сервер B4Bill недоступний (HTTP ${response.status}). Перевірте адресу API в налаштуваннях.`);
        throw new Error('Сервер B4Bill повернув неочікувану відповідь. Спробуйте ще раз пізніше.');
      }
      if (!response.ok) throw new Error(data.error || 'Не вдалося завантажити історію.');
      setHistory(Array.isArray(data.items) ? data.items : []); if (data.access) setAccess(data.access);
    } catch (e) { setHistoryError(e instanceof Error ? e.message : 'Історія тимчасово недоступна. Перевірте з’єднання й повторіть спробу.'); }
    finally { setHistoryBusy(false); }
  }

  async function saveApi() {
    const normalized = cleanBase(apiBase);
    try { const parsed = new URL(normalized); if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error(); }
    catch { presentDialog('Перевірте адресу', 'Вкажіть адресу сервера з https:// або http://.'); return; }
    setApiBase(normalized); await AsyncStorage.setItem(KEY_API, normalized);
    await loadHistory(normalized, deviceId);
    presentDialog('Збережено', 'Адресу сервера оновлено.');
  }

  async function chooseRegion(code: string) {
    const found = REGIONS.find(item => item.code === code); if (!found) return;
    setRegion(code); setLocale(found.locale);
    await Promise.all([AsyncStorage.setItem(KEY_REGION, code), AsyncStorage.setItem(KEY_LOCALE, found.locale)]);
  }

  async function chooseLocale(value: string) { setLocale(value); await AsyncStorage.setItem(KEY_LOCALE, value); }

  async function apiFetch(path: string, init: RequestInit = {}, base = cleanBase(apiBase)) {
    const cookie = sessionCookie || await getSessionCookie();
    const headers = new Headers(init.headers);
    let targetOrigin = '';
    try { targetOrigin = new URL(base).origin; } catch { throw new Error('Перевірте адресу сервера B4Bill у налаштуваннях.'); }
    if (cookie && TRUSTED_API_ORIGINS.has(targetOrigin)) headers.set('cookie', cookie);
    if (Platform.OS !== 'web' && path.startsWith('/api/subscription-radar') && init.method === 'POST') headers.set('origin', base);
    if (Platform.OS !== 'web' && path === '/api/billing/wayforpay/checkout' && init.method === 'POST') headers.set('origin', base);
    const response = await fetchWithTimeout(`${base}${path}`, { ...init, headers });
    if (response.status === 401 && cookie && TRUSTED_API_ORIGINS.has(targetOrigin)) {
      await clearSessionCookie(); setSessionCookie(''); setUser(null); setPlanner([]); setAccess(null);
      setAuthError('Сесія завершилася. Увійдіть знову, щоб продовжити.');
    }
    return response;
  }

  async function logIn() {
    if (Platform.OS === 'web') { presentDialog('Вхід у мобільному застосунку', 'У браузерному попередньому перегляді доступний лише інтерфейс. Увійдіть через Android або iOS застосунок.'); return; }
    const email = loginEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || loginPassword.length < 8) { setAuthError('Введіть коректний email і пароль від 8 символів.'); return; }
    Keyboard.dismiss();
    setAuthBusy(true); setAuthError('');
    try {
      const challengeResponse = await fetchWithTimeout(`${cleanBase(apiBase)}/api/auth/password/challenge`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, purpose: 'login' }) });
      const challenge = await challengeResponse.json() as { challengeId?: unknown; nonce?: unknown; salt?: unknown; iterations?: unknown; error?: string };
      if (!challengeResponse.ok) throw new Error(challenge.error || 'Не вдалося підготувати вхід.');
      if (typeof challenge.challengeId !== 'string' || typeof challenge.nonce !== 'string' || typeof challenge.salt !== 'string' || !Number.isInteger(challenge.iterations) || (challenge.iterations as number) < 1 || (challenge.iterations as number) > 1_000_000) {
        throw new Error('Сервер надіслав некоректні параметри входу. Оновіть застосунок і повторіть спробу.');
      }
      const iterations = challenge.iterations as number;
      const oldVerifier = await deriveVerifier(loginPassword, challenge.salt, iterations);
      const proof = toHex(hmac(sha256, oldVerifier, encoder.encode(`sift-password-v1|login|${email}|${challenge.challengeId}|${challenge.nonce}`)));
      let upgrade: { salt: string; passwordVerifier: string; passwordIterations: number } | undefined;
      let upgradeProof: string | undefined;
      if (iterations < PASSWORD_ITERATIONS) {
        const salt = toBase64Url(getRandomBytes(24));
        const passwordVerifier = toHex(await deriveVerifier(loginPassword, salt, PASSWORD_ITERATIONS));
        upgrade = { salt, passwordVerifier, passwordIterations: PASSWORD_ITERATIONS };
        upgradeProof = toHex(hmac(sha256, oldVerifier, encoder.encode(`sift-password-upgrade-v1|${email}|${challenge.challengeId}|${challenge.nonce}|${salt}|${passwordVerifier}`)));
      }
      const response = await fetchWithTimeout(`${cleanBase(apiBase)}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, challengeId: challenge.challengeId, proof, ...(upgrade ? { upgrade, upgradeProof } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не вдалося увійти.');
      const setCookie = response.headers.get('set-cookie') || '';
      const token = setCookie.match(/(?:^|,\s*)sift_session=([^;,\s]+)/)?.[1];
      if (!token) throw new Error('Сервер не повернув сесію. Спробуйте оновити застосунок.');
      const cookie = `sift_session=${token}`;
      await storeSessionCookie(cookie);
      setSessionCookie(cookie); setUser(data.user); setLoginPassword(''); setAuthError('');
      setTab('home');
      void loadHistory();
      presentDialog('Вхід виконано', `Ви увійшли як ${data.user.email}.`);
    } catch (e) { setAuthError(e instanceof Error ? e.message : 'Не вдалося з’єднатися із сервісом входу.'); }
    finally { setAuthBusy(false); }
  }

  async function logOut() {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch { /* Local sign-out still clears this device session. */ }
    await clearSessionCookie(); setSessionCookie(''); setUser(null); setPlanner([]); setAccess(null);
    await loadHistory();
  }

  async function syncStoreSubscription() {
    if (!user) return;
    try {
      const response = await apiFetch('/api/billing/store/sync', { method: 'POST' });
      const data = await response.json() as { error?: string; access?: Access };
      if (!response.ok) throw new Error(data.error || 'Магазин ще не підтвердив підписку на сервері.');
      if (data.access) setAccess(data.access);
      setStoreError('');
    } catch (error) {
      setStoreError(error instanceof Error ? error.message : 'Не вдалося синхронізувати підписку з акаунтом B4Bill.');
    }
  }

  async function buyProWithStore() {
    setStoreError(''); setStoreMessage('');
    if (!user) { presentDialog('Увійдіть у B4Bill', 'Покупка прив’язується до вашого акаунта, щоб працювати на iPhone, Android та сайті.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Увійти', onPress: () => setTab('settings') }]); return; }
    if (!user.emailVerified) { presentDialog('Підтвердіть email', 'Підтверджена адреса потрібна, щоб синхронізувати покупку з вашим акаунтом.', [{ text: 'Зрозуміло', onPress: () => setTab('settings') }]); return; }
    if (!storeConfigured || !storeProPackage) { setStoreError('B4Bill Pro зараз недоступний для покупки в магазині цього пристрою. Спробуйте пізніше.'); return; }
    if (!acceptCheckoutTerms || !acceptCheckoutPrivacy) { setStoreError('Підтвердьте умови та приватність перед підпискою.'); return; }
    setStoreBusy(true);
    try {
      const result = await Purchases.purchasePackage(storeProPackage);
      const active = Boolean(result.customerInfo.entitlements.active[STORE_ENTITLEMENT]);
      setStoreHasPro(active);
      if (!active) throw new Error('Магазин завершив оплату, але доступ ще не підтверджений. Спробуйте відновити покупки трохи пізніше.');
      await syncStoreSubscription();
      setStoreMessage('Підписку підтверджено. Вона синхронізується з вашим акаунтом B4Bill на інших пристроях.');
    } catch (error) {
      const purchaseError = error as { userCancelled?: boolean; message?: string };
      if (!purchaseError.userCancelled) setStoreError(purchaseError.message || 'Не вдалося завершити покупку через магазин. Спробуйте ще раз.');
    } finally { setStoreBusy(false); }
  }

  async function restoreStorePurchases() {
    if (!user) { presentDialog('Увійдіть у B4Bill', 'Спершу увійдіть у той самий акаунт, де має з’явитися покупка.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Увійти', onPress: () => setTab('settings') }]); return; }
    if (!storeConfigured) { setStoreError('Магазинні покупки ще не налаштовані для цієї збірки.'); return; }
    setStoreBusy(true); setStoreError(''); setStoreMessage('');
    try {
      const info = await Purchases.restorePurchases();
      const active = Boolean(info.entitlements.active[STORE_ENTITLEMENT]);
      setStoreHasPro(active);
      const response = await apiFetch('/api/billing/store/sync', { method: 'POST' });
      const data = await response.json() as { error?: string; access?: Access };
      if (!response.ok) throw new Error(data.error || 'Не вдалося синхронізувати відновлену покупку.');
      if (data.access) setAccess(data.access);
      setStoreMessage(active ? 'Покупку відновлено й синхронізовано з акаунтом B4Bill.' : 'У цьому магазинному акаунті не знайдено активної B4Bill Pro підписки.');
    } catch (error) { setStoreError(error instanceof Error ? error.message : 'Не вдалося відновити покупку.'); }
    finally { setStoreBusy(false); }
  }

  async function manageStoreSubscription() {
    if (!storeConfigured) { setStoreError('Керування магазинною підпискою недоступне в цій збірці.'); return; }
    try { await Purchases.showManageSubscriptions(); }
    catch (error) { setStoreError(error instanceof Error ? error.message : 'Не вдалося відкрити налаштування підписки магазину.'); }
  }

  async function loadPlanner() {
    if (!user || access?.plan !== 'pro') return;
    setPlannerBusy(true); setPlannerError('');
    try {
      const response = await apiFetch('/api/watchlist'); const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не вдалося завантажити Planner.');
      setPlanner(Array.isArray(data.items) ? data.items : []);
    } catch (e) { setPlannerError(e instanceof Error ? e.message : 'Planner тимчасово недоступний.'); }
    finally { setPlannerBusy(false); }
  }

  async function savePlanner(scanId: string, status: PlannerItem['status'], note = '', reviewAt = '') {
    setPlannerBusy(true); setPlannerError('');
    try {
      const response = await apiFetch('/api/watchlist', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scanId, status, note, reviewAt }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Не вдалося зберегти запис.');
      setPlanner(data.items || []); setEditingPlannerId(null); setPlannerNote(''); setPlannerDate('');
    } catch (e) { setPlannerError(e instanceof Error ? e.message : 'Не вдалося зберегти запис.'); }
    finally { setPlannerBusy(false); }
  }

  async function deletePlanner(scanId: string) {
    setPlannerBusy(true); setPlannerError('');
    try {
      const response = await apiFetch('/api/watchlist', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scanId }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Не вдалося видалити запис.');
      setPlanner(data.items || []);
    } catch (e) { setPlannerError(e instanceof Error ? e.message : 'Не вдалося видалити запис.'); }
    finally { setPlannerBusy(false); }
  }

  async function loadRadar() {
    if (!user || access?.plan !== 'pro') { setRadar(null); return; }
    setRadarBusy(true); setRadarError('');
    try {
      const response = await apiFetch('/api/subscription-radar'); const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не вдалося завантажити підписки.');
      setRadar(data as RadarState);
    } catch (e) { setRadarError(e instanceof Error ? e.message : 'Subscription Radar тимчасово недоступний.'); }
    finally { setRadarBusy(false); }
  }

  async function loadSavings() {
    if (!user) { setSavings(null); return; }
    setSavingsBusy(true); setSavingsError('');
    try { const response = await apiFetch('/api/savings'); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Не вдалося завантажити Savings Tracker.'); setSavings(data as SavingsData); }
    catch (e) { setSavingsError(e instanceof Error ? e.message : 'Savings Tracker тимчасово недоступний.'); }
    finally { setSavingsBusy(false); }
  }

  async function radarPost(action: 'create' | 'rotate' | 'set_reminders' | 'edit_item', enabled?: boolean, item?: RadarItem) {
    setRadarBusy(true); setRadarError('');
    try {
      const digits = currencyDivisor(radarCurrency);
      const amountMinor = Math.round(Number(radarAmount.replace(',', '.')) * digits);
      const body = action === 'create' || action === 'rotate' ? { action } : action === 'set_reminders' ? { action, enabled } : { action, id: item?.id, serviceName: radarService, amountMinor, currency: radarCurrency, nextChargeDate: radarDate };
      const response = await apiFetch('/api/subscription-radar', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Не вдалося оновити Subscription Radar.');
      setRadar(data as RadarState);
      if (action === 'edit_item') setEditingRadarId(null);
    } catch (e) { setRadarError(e instanceof Error ? e.message : 'Не вдалося оновити Subscription Radar.'); }
    finally { setRadarBusy(false); }
  }

  async function deleteRadarItem(itemId: string) {
    setRadarBusy(true); setRadarError('');
    try { const response = await apiFetch('/api/subscription-radar', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ itemId }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Не вдалося видалити імпорт.'); setRadar(data as RadarState); }
    catch (e) { setRadarError(e instanceof Error ? e.message : 'Не вдалося видалити імпорт.'); }
    finally { setRadarBusy(false); }
  }

  async function openGmailForwarding() {
    if (!user) { presentDialog('Увійдіть у B4Bill', 'Для адреси пересилання потрібен акаунт B4Bill.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Увійти', onPress: () => setTab('settings') }]); return; }
    if (access?.plan !== 'pro') { setTab('pro'); return; }
    if (!radar?.address) await radarPost('create');
    setGmailGuide(true);
  }

  async function shareGmailAddress() { if (!radar?.address) return; try { await Share.share({ title: 'Адреса B4Bill для чеків', message: radar.address }); } catch { /* Sharing is optional. */ } }

  async function refreshHistory() { setRefreshing(true); await loadHistory(); setRefreshing(false); }

  useEffect(() => { if (loaded && tab === 'history') void loadHistory(); }, [loaded, tab]);
  useEffect(() => { if (!loaded || tab !== 'planner') return; const timer = setTimeout(() => void loadPlanner(), 0); return () => clearTimeout(timer); }, [loaded, tab, user, access?.plan]);
  useEffect(() => { if (!loaded || (tab !== 'home' && tab !== 'insights')) return; const timer = setTimeout(() => void loadRadar(), 0); return () => clearTimeout(timer); }, [loaded, tab, user, access?.plan]);
  useEffect(() => { if (!loaded || tab !== 'savings') return; const timer = setTimeout(() => void loadSavings(), 0); return () => clearTimeout(timer); }, [loaded, tab, user]);
  const decision = report?.decision === 'buy' ? 'Можна розглядати' : report?.decision === 'wait' ? 'Спершу перевірте' : report?.decision === 'close' ? 'Зверніть увагу' : 'Результат аналізу';
  const historyScoreBand = (score: number) => score >= 75 ? 'strong' : score >= 45 ? 'mixed' : 'low';
  const historyDecisionLabel = (result: Report) => result.decision === 'buy' ? 'Можна розглядати' : result.decision === 'close' ? 'Зверніть увагу' : 'Перевірте деталі';
  const historyAverageScore = history.length ? Math.round(history.reduce((total, item) => total + item.result.score, 0) / history.length) : 0;
  const historyAttentionCount = history.filter(item => item.result.score < 45 || item.result.decision === 'close').length;
  const filteredHistory = history.filter(item => {
    const result = item.result;
    const searchText = `${result.title} ${result.host} ${result.url} ${result.verdict} ${(result.findings || []).map(finding => `${finding.title} ${finding.summary}`).join(' ')}`.toLowerCase();
    return searchText.includes(historySearch.trim().toLowerCase()) && (historyFilter === 'all' || historyScoreBand(result.score) === historyFilter);
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const todayKey = localDateKey();
  const nearCharges = radar?.items.filter(item => item.next_charge_date >= todayKey && item.next_charge_date <= localDateKeyAfter(7)) || [];
  const nextCharge = radar?.items.filter(item => item.next_charge_date >= todayKey).sort((a,b) => a.next_charge_date.localeCompare(b.next_charge_date))[0];
  const sourceReadyCount = radar?.address || (user && access?.plan === 'pro' && radar?.configured) ? 2 : 1;
  const dueLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const plannerOpenCount = planner.filter(item => item.status === 'considering').length;
  const plannerUpcomingCount = planner.filter(item => item.status === 'considering' && item.review_at && item.review_at >= todayKey).length;
  const plannerDoneCount = planner.length - plannerOpenCount;
  const plannerOverdueCount = planner.filter(item => item.status === 'considering' && item.review_at && item.review_at < todayKey).length;
  const filteredPlanner = planner.filter(item => {
    const matchesSearch = `${item.title} ${item.url} ${item.note}`.toLowerCase().includes(plannerSearch.trim().toLowerCase());
    const matchesFilter = plannerFilter === 'all' || (plannerFilter === 'active' && item.status === 'considering') || (plannerFilter === 'upcoming' && item.status === 'considering' && Boolean(item.review_at && item.review_at >= todayKey)) || (plannerFilter === 'done' && item.status !== 'considering');
    return matchesSearch && matchesFilter;
  }).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'considering' ? -1 : 1;
    if (a.review_at && b.review_at) return a.review_at.localeCompare(b.review_at);
    return a.review_at ? -1 : b.review_at ? 1 : a.title.localeCompare(b.title);
  });
  const plannerHost = (value: string) => { try { return new URL(value).hostname; } catch { return value; } };
  const scanUrlPreview = (() => { const value = url.trim(); if (!value) return null; try { const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`; const parsed = new URL(candidate); return ['https:', 'http:'].includes(parsed.protocol) && parsed.hostname.includes('.') ? { host: parsed.hostname, secure: parsed.protocol === 'https:' } : null; } catch { return null; } })();
  const homeGreeting = new Date().getHours() < 12 ? 'Доброго ранку' : new Date().getHours() < 18 ? 'Добрий день' : 'Добрий вечір';
  const homeFocusTitle = nearCharges.length ? `Незабаром списання · ${nearCharges[0].service_name}` : history[0] ? `Поверніться до звіту · ${history[0].result.title || history[0].result.host}` : 'Перевірте умови перед наступною оплатою';
  const homeFocusBody = nearCharges.length ? `${money(nearCharges[0].amount_minor, nearCharges[0].currency, locale)} · ${dueLabel(nearCharges[0].next_charge_date)}. Перевірте деталі завчасно.` : history[0] ? `${history[0].result.score}/100 ясності · відкрийте звіт і продовжіть із Planner.` : 'Знайдіть автопродовження, умови скасування та ціну ще до покупки.';

  return <SafeAreaView style={s.safe}>
    <StatusBar hidden barStyle="dark-content" backgroundColor={colors.paper} />
    <View style={s.topbar}><View style={s.brandLockup}><Image source={require('./assets/b4bill-icon.png')} style={s.brandIcon} resizeMode="contain"/><View><Text style={s.wordmark}>B4Bill</Text><Text style={s.tagline}>УМОВИ БЕЗ СЮРПРИЗІВ</Text></View></View><View style={s.topbarActions}><Pressable onPress={() => setTab('pro')} style={s.headerPlan} accessibilityRole="button" accessibilityLabel="Відкрити сторінку B4Bill Pro"><View style={s.headerPlanDot}/><Text style={s.headerPlanText}>{access?.plan === 'pro' ? 'PRO' : 'B4Bill PRO'}</Text><ArrowUpRight size={11} color="#587d2b"/></Pressable><Pressable onPress={() => setTab('settings')} style={s.avatar} accessibilityLabel="Відкрити акаунт"><UserRound size={18} color={colors.ink} strokeWidth={2.2}/></Pressable></View></View>
    <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView key={tab} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={tab === 'history' ? <RefreshControl refreshing={refreshing} onRefresh={() => void refreshHistory()} tintColor="#729d2e"/> : undefined}>
        {tab === 'savings' && <SavingsPanel user={user} data={savings} busy={savingsBusy} error={savingsError} locale={locale} onLogin={() => setTab('settings')} onRetry={() => void loadSavings()} onScan={() => setTab('scan')}/>}
        {tab === 'banking' && <MockBankingHub locale={locale} defaultCountry={region} onBack={() => setTab('home')} onInsights={() => setTab('insights')}/>}
        <SubscriptionHub locale={locale} userId={user?.id || null} apiFetch={(path, init) => apiFetch(path, init)} visible={tab === 'subscriptions'} onLogin={() => setTab('settings')} onScan={() => setTab('scan')} suggestion={suggestedSubscription} onSuggestionHandled={()=>setSuggestedSubscription(null)}/>
        {tab==='insights'&&<RecurringInsights locale={locale} userId={user?.id||null} emailItems={radar?.items||[]} onBack={()=>setTab('home')} onAdd={item=>{setSuggestedSubscription({...item,enableReminder:true});setTab('subscriptions')}}/>}
        {tab === 'pro' && <>
          <View style={s.eyebrow}><View style={s.liveDot}/><Text style={s.eyebrowText}>ПЛАН І ОПЛАТА</Text></View>
          <Text style={s.heading}>Плани B4Bill</Text>
          <Text style={s.intro}>Оберіть рівень контролю: одна перевірка, повний Pro чи майбутня аналітика банківських платежів.</Text>
          <View style={t.proHero}><View style={t.proHeroTop}><View style={t.proMark}><Sparkles size={21} color={colors.green}/></View><View style={t.proStatusPill}><View style={t.proStatusDot}/><Text style={t.proStatusText}>{access?.plan === 'pro' ? 'ВАШ ПЛАН' : 'НАЙПОПУЛЯРНІШИЙ'}</Text></View></View><Text style={t.proHeroTitle}>{access?.plan === 'pro' ? 'Pro активовано.' : 'B4Bill Pro — більше ясності щодня.'}</Text><Text style={t.proHeroBody}>{access?.plan === 'pro' ? 'Усі переваги B4Bill Pro доступні у вашому акаунті.' : 'Безлімітні перевірки, повні докази та інструменти для рішень — збережені у вашому акаунті.'}</Text><View style={t.proPriceRow}><Text style={t.proPrice}>$6.90</Text><Text style={t.proPricePeriod}>/ місяць · як на сайті · скасування будь-коли</Text></View><View style={t.proDivider}/><View style={t.proBenefit}><Check size={15} color={colors.green}/><Text style={t.proBenefitText}>Необмежені перевірки та повні докази</Text></View><View style={t.proBenefit}><Check size={15} color={colors.green}/><Text style={t.proBenefitText}>AI-переклад кожної знайденої умови</Text></View><View style={t.proBenefit}><Check size={15} color={colors.green}/><Text style={t.proBenefitText}>Історія, Planner, нагадування й доступ на ваших пристроях</Text></View><View style={t.proBenefit}><Check size={15} color={colors.green}/><Text style={t.proBenefitText}>Subscription Radar: імпорт чеків і керування списаннями</Text></View><Text style={t.proUsdNote}>Ціни в USD. Остаточну валюту та суму покаже платіжний провайдер до підтвердження.</Text></View>
          <View style={t.proPaymentCard}><View style={t.proPaymentHeading}><View><Text style={t.proSectionTitle}>{storeHasPro || access?.plan === 'pro' ? 'B4Bill Pro активний' : 'Підписка B4Bill Pro'}</Text><Text style={t.proSectionHint}>{storeConnected ? 'Захищена оплата в магазині вашого пристрою' : Platform.OS === 'ios' ? 'Оплата через Apple App Store' : 'Оплата через Google Play'}</Text></View><View style={t.proLock}><ShieldCheck size={17} color="#5e8b1c"/></View></View>
            {!storeHasPro && access?.plan !== 'pro' && <><View style={t.walletMethods}><View style={t.walletBadge}><Text style={t.walletApple}>{Platform.OS === 'ios' ? 'APPLE APP STORE' : 'GOOGLE PLAY'}</Text></View><View style={t.walletBadge}><Text style={t.walletMethodText}>Нативна покупка</Text></View></View><Text style={t.proFinePrint}>Підтвердження й оплата відбуваються у системному вікні Apple або Google. Карткові дані не вводяться в B4Bill і не передаються нашому серверу.</Text>
              {user && !user.emailVerified ? <View style={t.proNotice}><Text style={t.proNoticeText}>Підтвердіть email у B4Bill, щоб покупки синхронізувалися між вашими пристроями.</Text><Pressable onPress={() => setTab('settings')}><Text style={t.proNoticeLink}>Відкрити акаунт →</Text></Pressable></View> : null}
              <Pressable style={t.proConsentRow} onPress={() => setAcceptCheckoutTerms(value => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: acceptCheckoutTerms }}><View style={[t.proCheckbox, acceptCheckoutTerms && t.proCheckboxOn]}>{acceptCheckoutTerms && <Check size={12} color={colors.ink}/>}</View><Text style={t.proConsentText}>Приймаю умови користування й прошу активувати Pro після підтвердження магазином.</Text></Pressable><Pressable style={t.proConsentRow} onPress={() => setAcceptCheckoutPrivacy(value => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: acceptCheckoutPrivacy }}><View style={[t.proCheckbox, acceptCheckoutPrivacy && t.proCheckboxOn]}>{acceptCheckoutPrivacy && <Check size={12} color={colors.ink}/>}</View><Text style={t.proConsentText}>Ознайомився(-лася) з політикою приватності та правилами повернення.</Text></Pressable><View style={t.proLegalLinks}><Pressable onPress={() => void Linking.openURL(`${cleanBase(apiBase)}/terms`)}><Text style={t.proLegalLink}>Умови</Text></Pressable><Pressable onPress={() => void Linking.openURL(`${cleanBase(apiBase)}/privacy`)}><Text style={t.proLegalLink}>Приватність</Text></Pressable><Pressable onPress={() => void Linking.openURL(`${cleanBase(apiBase)}/refund`)}><Text style={t.proLegalLink}>Повернення</Text></Pressable></View>
              <Pressable disabled={storeBusy || !acceptCheckoutTerms || !acceptCheckoutPrivacy} style={[t.proPayButton, (storeBusy || !acceptCheckoutTerms || !acceptCheckoutPrivacy) && s.disabled]} onPress={() => void buyProWithStore()}>{storeBusy ? <ActivityIndicator color={colors.ink}/> : <><Text style={t.proPayButtonText}>{storeProPackage ? `Купити B4Bill Pro · ${storeProPackage.product.priceString} / місяць` : !user ? 'Увійти й купити B4Bill Pro' : 'Купити B4Bill Pro · $6.90 / місяць'}</Text><ArrowUpRight size={17} color={colors.ink}/></>}</Pressable>
            </>}
            {(storeHasPro || access?.plan === 'pro') && <View style={t.proActive}><Check size={15} color="#5e8b1c"/><Text style={t.proActiveText}>B4Bill Pro активний для {user?.email || 'вашого акаунта'}; доступ синхронізується через ваш ID B4Bill.</Text></View>}
            {storeHasPro && <Pressable style={t.proReopenButton} onPress={() => void manageStoreSubscription()}><Text style={t.proReopenText}>Керувати підпискою в Apple / Google</Text></Pressable>}
            <Pressable disabled={storeBusy} style={t.restoreStoreButton} onPress={() => void restoreStorePurchases()}>{storeBusy ? <ActivityIndicator size="small" color="#5e8b1c"/> : <RefreshCw size={13} color="#5e8b1c"/>}<Text style={t.restoreStoreText}>Відновити покупки й синхронізувати акаунт</Text></Pressable>
            {storeError ? <View style={s.errorBox}><Text style={s.errorText}>{storeError}</Text></View> : null}{storeMessage ? <View style={t.proPaymentMessage}><Text style={t.proPaymentMessageText}>{storeMessage}</Text></View> : null}
          </View>
          <View style={t.planSectionHeading}><View><Text style={t.planSectionTitle}>Оберіть свій формат</Text><Text style={t.planSectionHint}>Без прихованих рівнів і дрібного шрифту</Text></View><View style={t.planCompareBadge}><Check size={11} color="#5e8b1c"/><Text style={t.planCompareBadgeText}>ПОРІВНЯННЯ</Text></View></View>
          <View style={t.planSingleCard}><View style={t.planCardTop}><View><Text style={t.planEyebrow}>ОДНА ВАЖЛИВА ПОКУПКА</Text><Text style={t.planName}>One B4Bill</Text></View><View style={t.planPriceBox}><Text style={t.planCardPrice}>$1.49</Text><Text style={t.planCardPeriod}>за звіт · без автопродовження</Text></View></View><Text style={t.planDescription}>Повний звіт, усі докази й переклад для одного рішення. Ціна відповідає тарифу на сайті; магазинний checkout для разового звіту ще готується.</Text><View style={t.planTags}><Text style={t.planTag}>1 повна перевірка</Text><Text style={t.planTag}>Без автопродовження</Text></View></View>
          <View style={t.planBankCard}><View style={t.planBankTop}><View style={t.planBankIcon}><WalletCards size={19} color={colors.green}/></View><View style={t.planBankLabel}><Text style={t.planEyebrowLight}>НАСТУПНИЙ РІВЕНЬ</Text><Text style={t.planBankName}>B4Bill Pro Bank</Text></View><View style={t.planComingBadge}><Text style={t.planComingText}>SOON</Text></View></View><View style={t.planBankPriceRow}><Text style={t.planBankPrice}>$14.90</Text><Text style={t.planBankPeriod}>/ місяць · план запуску</Text></View><Text style={t.planBankBody}>Для тих, хто хоче знаходити регулярні платежі прямо у виписці. Доступ до реальних банків з’явиться лише в країнах із перевіреним провайдером.</Text><View style={t.planBankDivider}/><View style={t.planFutureFeature}><Check size={13} color={colors.green}/><Text style={t.planFutureText}>Read-only підключення банків через офіційний consent-flow</Text></View><View style={t.planFutureFeature}><Check size={13} color={colors.green}/><Text style={t.planFutureText}>Виявлення повторних списань, зміни ціни й можливих дублікатів</Text></View><View style={t.planFutureFeature}><Check size={13} color={colors.green}/><Text style={t.planFutureText}>Єдиний огляд ручних, email- і банківських підписок</Text></View><View style={t.planDemoNotice}><ShieldCheck size={14} color="#e7c879"/><Text style={t.planDemoText}>Банківський тариф стане доступним після запуску реальних підключень у вашій країні.</Text></View></View>
          <View style={t.planFeatureHeading}><Text style={t.planSectionTitle}>Що ще всередині Pro</Text><Text style={t.planSectionHint}>Корисне до, під час і після оплати</Text></View>
          <View style={t.planFeatureGrid}><Pressable style={t.planFeatureCard} onPress={() => setTab('subscriptions')}><View style={t.planFeatureIcon}><CalendarDays size={17} color="#5e8b1c"/></View><Text style={t.planFeatureTitle}>Календар списань</Text><Text style={t.planFeatureBody}>Наступні дати, суми та нагадування в одному місці.</Text></Pressable><Pressable style={t.planFeatureCard} onPress={() => setTab('savings')}><View style={t.planFeatureIcon}><Banknote size={17} color="#5e8b1c"/></View><Text style={t.planFeatureTitle}>Огляд заощаджень</Text><Text style={t.planFeatureBody}>Бачте наслідки рішень і динаміку власних заощаджень.</Text></Pressable><Pressable style={t.planFeatureCard} onPress={() => setTab('insights')}><View style={t.planFeatureIcon}><Sparkles size={17} color="#5e8b1c"/></View><Text style={t.planFeatureTitle}>Розумні збіги</Text><Text style={t.planFeatureBody}>Переглядайте знайдену регулярність і підтверджуйте висновки.</Text></Pressable><Pressable style={t.planFeatureCard} onPress={() => setTab('history')}><View style={t.planFeatureIcon}><History size={17} color="#5e8b1c"/></View><Text style={t.planFeatureTitle}>Ваша база рішень</Text><Text style={t.planFeatureBody}>Повертайтеся до звітів, коли умови або ціна змінилися.</Text></Pressable></View>
          <Text style={t.proPolicyNote}>Підписка на цифрові функції. Для публікації в App Store можуть знадобитися In‑App Purchase та відповідні налаштування Apple; доступні способи оплати залежать від правил магазину й країни.</Text>
        </>}
        {tab === 'home' && <>
          <View style={t.homeGreetingRow}><View><Text style={t.homeGreeting}>{homeGreeting}{user ? `, ${user.email.split('@')[0]}` : ''}</Text><Text style={t.homeDate}>{new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</Text></View><Pressable style={t.homePlanChip} onPress={() => setTab('pro')}><Sparkles size={12} color="#5e8b1c"/><Text style={t.homePlanChipText}>{access?.plan === 'pro' ? 'PRO' : 'ВІДКРИТИ PRO'}</Text></Pressable></View>
          <View style={t.homeHero}><View style={t.homeHeroOrnament}/><View style={t.homeHeroTop}><View style={t.homeHeroBadge}><View style={s.headerPlanDot}/><Text style={t.homeHeroBadgeText}>B4Bill · ВАШ ФІНАНСОВИЙ ПРОСТІР</Text></View><View style={t.homeHeroGlyph}><WalletCards size={19} color={colors.green}/></View></View><Text style={t.homeHeroTitle}>Більше ясності.{ '\n' }Менше сюрпризів.</Text><Text style={t.homeHeroBody}>Підписки, умови та рішення — зібрані для вас в одному місці.</Text><View style={t.homeHeroStats}><View style={t.homeHeroStat}><Text style={t.homeHeroStatValue}>{radar?.items.length ?? '—'}</Text><Text style={t.homeHeroStatLabel}>ІМПОРТОВАНО</Text></View><View style={t.homeHeroDivider}/><View style={t.homeHeroStat}><Text style={t.homeHeroStatValue}>{nearCharges.length}</Text><Text style={t.homeHeroStatLabel}>СПИСАНЬ · 7 ДНІВ</Text></View><View style={t.homeHeroDivider}/><View style={t.homeHeroStat}><Text style={t.homeHeroStatValue}>{history.length}</Text><Text style={t.homeHeroStatLabel}>ЗВІТІВ B4Bill</Text></View></View><Pressable style={t.homeHeroCta} onPress={() => setTab('subscriptions')}><Text style={t.homeHeroCtaText}>Керувати підписками</Text><ArrowRight size={16} color={colors.ink}/></Pressable></View>
          <Pressable style={t.homeFocusCard} onPress={() => nearCharges.length ? setTab('subscriptions') : history.length ? (setReport(history[0]!.result), setTab('scan')) : setTab('scan')}><View style={t.homeFocusIcon}><CalendarDays size={18} color="#5e8b1c"/></View><View style={s.flex}><Text style={t.homeFocusEyebrow}>{nearCharges.length ? 'ФОКУС НА ЦЕЙ ТИЖДЕНЬ' : history.length ? 'ПРОДОВЖІТЬ ІЗ ВАШОГО ОСТАННЬОГО ЗВІТУ' : 'ВАШ НАСТУПНИЙ КРОК'}</Text><Text style={t.homeFocusTitle} numberOfLines={1}>{homeFocusTitle}</Text><Text style={t.homeFocusBody} numberOfLines={2}>{homeFocusBody}</Text></View><ArrowRight size={16} color={colors.muted}/></Pressable>
          <View style={t.homeQuickHeading}><Text style={t.homeQuickTitle}>Що зробимо сьогодні?</Text><Text style={t.homeQuickHint}>ШВИДКІ ДІЇ</Text></View>
          <View style={t.homeQuickGrid}><Pressable style={t.homeQuickCardPrimary} onPress={() => setTab('scan')}><View style={t.homeQuickIconPrimary}><ScanSearch size={18} color={colors.ink}/></View><Text style={t.homeQuickCardTitle}>Сканувати</Text><Text style={t.homeQuickCardBody}>Перевірити умови до покупки</Text><ArrowUpRight size={15} color={colors.ink} style={t.homeQuickArrow}/></Pressable><Pressable style={t.homeQuickCard} onPress={() => setTab('subscriptions')}><View style={t.homeQuickIcon}><WalletCards size={18} color="#5e8b1c"/></View><Text style={t.homeQuickCardTitle}>Підписки</Text><Text style={t.homeQuickCardBody}>Дати, суми й нагадування</Text><ArrowUpRight size={15} color={colors.muted} style={t.homeQuickArrow}/></Pressable></View>
          <View style={s.sectionHeading}><Text style={s.sectionTitle}>Підписки та списання</Text><Pressable onPress={() => setTab('subscriptions')} style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}><Text style={s.summaryLink}>Мої підписки</Text><ArrowUpRight size={13} color="#638a2f"/></Pressable></View>
          {radarBusy && !radar ? <View style={s.loadingCard}><ActivityIndicator color={colors.ink}/><Text style={s.loadingText}>Завантажуємо ваші підписки…</Text></View> : radar && <>
            <View style={s.summaryCard}><View style={s.summaryTop}><View><Text style={s.summaryLabel}>НАСТУПНІ СПИСАННЯ</Text><Text style={s.summaryCount}>{radar.items.length}<Text style={s.summaryUnit}> сервісів</Text></Text></View><View style={s.summaryIcon}><RefreshCw size={19} color={colors.green}/></View></View><View style={s.summaryFooter}><Text style={s.summaryFooterText}>{nearCharges.length ? `${nearCharges.length} списань у наступні 7 днів` : 'Немає списань у наступні 7 днів'}</Text><Pressable onPress={() => setTab('settings')}><Text style={s.summaryLink}>Керувати →</Text></Pressable></View></View>
            {nextCharge && <Pressable style={s.nextChargeCard} onPress={() => setTab('subscriptions')}>
              <View style={s.nextChargeIcon}><Clock3 size={18} color="#5e8b1c"/></View>
              <View style={s.flex}><Text style={s.nextChargeEyebrow}>НАСТУПНИЙ ПЛАТІЖ · {dueLabel(nextCharge.next_charge_date)}</Text><Text style={s.nextChargeName}>{nextCharge.service_name}</Text><Text style={s.nextChargeMeta}>Підтверджено {nextCharge.source_count} листами · переглянути підписки</Text></View>
              <View style={s.nextChargeEnd}><Text style={s.nextChargeAmount}>{money(nextCharge.amount_minor,nextCharge.currency,locale)}</Text><ArrowUpRight size={16} color="#5e8b1c"/></View>
            </Pressable>}
            <View style={s.emailPanel}><Text style={s.summaryLabel}>АДРЕСА ДЛЯ ПЕРЕСИЛАННЯ ЧЕКІВ</Text>{radar.address ? <><Text selectable style={s.emailAddress}>{radar.address}</Text><View style={s.actionRow}><Pressable style={s.smallPrimary} onPress={() => void shareGmailAddress()}><Text style={s.smallPrimaryText}>Поділитися адресою</Text></Pressable><Pressable style={s.smallSecondary} onPress={() => presentDialog('Змінити адресу?', 'Поточна адреса одразу перестане приймати нові листи.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Змінити', onPress: () => void radarPost('rotate') }])}><Text style={s.smallSecondaryText}>Змінити</Text></Pressable></View><Text style={s.emailPrivacy}>Текст і вкладення не зберігаються. Залишаються лише дата, сервіс і сума; технічний відбиток видаляється за 7 днів.</Text></> : <Text style={s.emailHelp}>{radar.configured ? 'Створіть приватну адресу та перешліть на неї підтвердження оплати.' : 'Адреса ще не налаштована для цього розгортання B4Bill.'}</Text>}{!radar.address && <Pressable disabled={!radar.configured || radarBusy} onPress={() => void radarPost('create')} style={[s.createAddressButton, (!radar.configured || radarBusy) && s.disabled]}><Text style={s.createAddressText}>{radar.configured ? 'Створити адресу' : 'Очікується налаштування пошти'}</Text><ArrowUpRight size={18} color={colors.ink}/></Pressable>}</View>
            {(radar.receiptSummary.needs_review || radar.receiptSummary.error || radar.receiptSummary.rejected) ? <View style={s.errorBox}><Text style={s.errorText}>Статуси листів за 7 днів: {radar.receiptSummary.processed || 0} додано; {radar.receiptSummary.needs_review || 0} потребують перевірки через неповні або неоднозначні дані; {radar.receiptSummary.error || 0} тимчасових помилок; {radar.receiptSummary.rejected || 0} не є чеком підписки. Текст листа не збережено — виправте чек і перешліть повторно.</Text></View> : null}
            {radar.items.map(item => <View key={item.id} style={[s.chargeRow, { flexWrap: 'wrap' }]}><View style={s.chargeDot}/><View style={s.flex}><Text style={s.chargeName}>{item.service_name}</Text><Text style={s.chargeDate}>Наступне списання · {dueLabel(item.next_charge_date)} · підтверджено {item.source_count} листами</Text></View><Text style={s.chargeAmount}>{money(item.amount_minor, item.currency, locale)}</Text><Pressable onPress={() => { setRadarService(item.service_name); setRadarAmount(String(item.amount_minor / currencyDivisor(item.currency))); setRadarCurrency(item.currency); setRadarDate(item.next_charge_date); setEditingRadarId(editingRadarId === item.id ? null : item.id); }}><Text style={s.link}>Виправити</Text></Pressable><Pressable onPress={() => presentDialog('Видалити імпорт?', `Видалити запис ${item.service_name}?`, [{ text: 'Скасувати', style: 'cancel' }, { text: 'Видалити', style: 'destructive', onPress: () => void deleteRadarItem(item.id) }])}><Text style={s.link}>Видалити</Text></Pressable>{editingRadarId === item.id && <View style={{ width: '100%', gap: 8 }}><TextInput value={radarService} onChangeText={setRadarService} placeholder="Сервіс" style={s.input}/><TextInput value={radarAmount} onChangeText={setRadarAmount} placeholder="Сума" keyboardType="decimal-pad" style={s.input}/><TextInput value={radarCurrency} onChangeText={setRadarCurrency} placeholder="Валюта (USD, EUR, GBP, UAH, PLN, CAD, AUD, JPY)" autoCapitalize="characters" style={s.input}/><TextInput value={radarDate} onChangeText={setRadarDate} placeholder="Дата YYYY-MM-DD" style={s.input}/><Pressable style={s.smallPrimary} onPress={() => void radarPost('edit_item', undefined, item)}><Text style={s.smallPrimaryText}>Зберегти виправлені дані</Text></Pressable></View>}</View>)}
            {radar.items.length === 0 && <Text style={s.emptyInline}>Щойно переслані листи зʼявляться тут після перевірки.</Text>}
            <View style={s.recommendation}><Text style={s.recommendationEyebrow}>ПОРАДА B4Bill</Text><Text style={s.recommendationText}>{nearCharges.length ? `Перевірте умови ${nearCharges[0].service_name} до списання ${dueLabel(nearCharges[0].next_charge_date)}.` : 'Перешліть підтвердження підписки, щоб завчасно бачити суму й дату наступного списання.'}</Text></View>
            <Pressable style={s.reminderRow} disabled={!radar.reminderConfigured || radarBusy} onPress={() => void radarPost('set_reminders', !radar.remindersEnabled)}><View style={s.flex}><Text style={s.reminderTitle}>Нагадати за 3 дні</Text><Text style={s.reminderBody}>{radar.reminderConfigured ? 'Email про суму й наступне списання' : 'Email-нагадування ще не налаштовані'}</Text></View><View style={[s.toggleTrack, radar.remindersEnabled && s.toggleOn]}><View style={[s.toggleKnob, radar.remindersEnabled && s.toggleKnobOn]}/></View></Pressable>
          </>}
          {!radar && <View style={s.connectCard}><View style={s.connectHeader}><View style={s.connectIcon}><Sparkles size={19} color={colors.ink}/></View><View style={s.flex}><Text style={s.connectTitle}>{user && access?.plan === 'pro' ? 'Subscription Radar' : 'Підключіть джерело підписок'}</Text><Text style={s.connectBody}>{user && access?.plan === 'pro' ? radarError || 'Перевірте з’єднання й повторіть спробу.' : 'Почнемо з безпечного пересилання листів про оплату. Доступно у Pro.'}</Text></View></View><Pressable style={s.connectButton} onPress={() => user && access?.plan === 'pro' ? void loadRadar() : user ? setTab('pro') : setTab('settings')}><Text style={s.connectButtonText}>{user && access?.plan === 'pro' ? 'Спробувати ще раз' : user ? 'Переглянути B4Bill Pro' : 'Увійти або створити акаунт'}</Text><ArrowUpRight size={17} color={colors.green}/></Pressable></View>}
          {radarError ? <View style={s.errorBox}><Text style={s.errorText}>{radarError}</Text></View> : null}
          <View style={overviewSourceStyles.heading}><View><Text style={s.sectionTitle}>Джерела даних</Text><Text style={overviewSourceStyles.headingHint}>Підключайте лише те, що вам потрібно</Text></View><View style={overviewSourceStyles.privacyBadge}><ShieldCheck size={12} color="#5d8428"/><Text style={overviewSourceStyles.privacyBadgeText}>ПІД КОНТРОЛЕМ</Text></View></View>
          <View style={overviewSourceStyles.panel}>
            <View style={overviewSourceStyles.coverageTop}><View style={overviewSourceStyles.coverageIcon}><Globe2 size={17} color="#5c871d"/></View><View style={s.flex}><Text style={overviewSourceStyles.coverageTitle}>Доступні канали</Text><Text style={overviewSourceStyles.coverageCaption}>Ручний облік і пересилання чеків</Text></View><Text style={overviewSourceStyles.coverageCount}>{sourceReadyCount}<Text style={overviewSourceStyles.coverageTotal}> / 2</Text></Text></View>
            <View style={overviewSourceStyles.progressTrack}><View style={[overviewSourceStyles.progressFill,{width:`${sourceReadyCount*50}%`}]}/></View>
            <Text style={overviewSourceStyles.progressCaption}>{radar?.address ? 'Пересилання чеків підключено' : user && access?.plan === 'pro' && radar?.configured ? 'Пересилання чеків готове до підключення' : 'Ручний облік працює · пересилання доступне в Pro'}</Text>
            <Pressable style={overviewSourceStyles.row} onPress={() => setTab('subscriptions')} accessibilityRole="button"><View style={overviewSourceStyles.rowIcon}><WalletCards size={17} color="#5c871d"/></View><View style={s.flex}><Text style={overviewSourceStyles.rowTitle}>Ручний облік</Text><Text style={overviewSourceStyles.rowCaption}>Суми, валюта, цикл і нагадування</Text></View><View style={overviewSourceStyles.statusReady}><Text style={overviewSourceStyles.statusReadyText}>ГОТОВО</Text></View><ArrowUpRight size={16} color="#74806d"/></Pressable>
            <Pressable style={overviewSourceStyles.row} onPress={() => void openGmailForwarding()} accessibilityRole="button"><View style={overviewSourceStyles.rowIcon}><Mail size={17} color="#5c871d"/></View><View style={s.flex}><Text style={overviewSourceStyles.rowTitle}>Чеки з Gmail</Text><Text style={overviewSourceStyles.rowCaption}>{radar?.address ? 'Адреса для пересилання активна' : user && access?.plan === 'pro' ? 'Пересилайте лише окремі листи про оплату' : 'Доступно у Pro · без доступу до скриньки'}</Text></View><View style={radar?.address ? overviewSourceStyles.statusReady : overviewSourceStyles.statusAction}><Text style={radar?.address ? overviewSourceStyles.statusReadyText : overviewSourceStyles.statusActionText}>{radar?.address ? 'АКТИВНО' : user && access?.plan === 'pro' ? 'ПІДКЛЮЧИТИ' : 'PRO'}</Text></View><ArrowUpRight size={16} color="#74806d"/></Pressable>
            <Pressable style={overviewSourceStyles.row} onPress={() => setTab('insights')} accessibilityRole="button"><View style={overviewSourceStyles.rowIcon}><Sparkles size={17} color="#5c871d"/></View><View style={s.flex}><Text style={overviewSourceStyles.rowTitle}>Аналітика регулярності</Text><Text style={overviewSourceStyles.rowCaption}>Цикл платежів, зміна ціни та можливі дублікати</Text></View><View style={overviewSourceStyles.statusAnalysis}><Text style={overviewSourceStyles.statusAnalysisText}>АНАЛІЗ</Text></View><ArrowUpRight size={16} color="#74806d"/></Pressable>
            <Pressable style={[overviewSourceStyles.row,overviewSourceStyles.rowLast]} onPress={() => setTab('banking')} accessibilityRole="button" accessibilityLabel="Відкрити демо-екран банківських рахунків"><View style={overviewSourceStyles.rowIconMuted}><Banknote size={17} color="#74806d"/></View><View style={s.flex}><Text style={overviewSourceStyles.rowTitle}>Банківські рахунки</Text><Text style={overviewSourceStyles.rowCaption}>Відкрити глобальний демо-каталог рахунків</Text></View><View style={overviewSourceStyles.statusSoon}><Text style={overviewSourceStyles.statusSoonText}>ДЕМО</Text></View><ArrowUpRight size={16} color="#74806d"/></Pressable>
            <View style={overviewSourceStyles.privacyNote}><ShieldCheck size={14} color="#5c871d"/><Text style={overviewSourceStyles.privacyNoteText}>Для чеків використовується лише ручне пересилання. B4Bill не читає поштову скриньку та не просить банківські паролі.</Text></View>
          </View>
          {gmailGuide && <View style={s.emailPanel}><Text style={s.summaryLabel}>ПЕРЕСИЛАННЯ З GMAIL</Text>{radar?.address ? <><Text selectable style={s.emailAddress}>{radar.address}</Text><Text style={s.emailPrivacy}>1. У Gmail відкрийте чек або підтвердження продовження. 2. Натисніть «Переслати» (на телефоні — меню ⋮ → «Переслати»). 3. Вставте адресу B4Bill вище й надішліть. Це пересилання окремого листа: B4Bill не читає скриньку. Після обробки перевірте сервіс, суму й дату у списку підписок.</Text><View style={s.actionRow}><Pressable style={s.smallPrimary} onPress={() => void shareGmailAddress()}><Text style={s.smallPrimaryText}>Поділитися адресою</Text></Pressable><Pressable style={s.smallSecondary} onPress={() => void Linking.openURL('https://mail.google.com/mail/u/0/#inbox')}><Text style={s.smallSecondaryText}>Відкрити Gmail</Text></Pressable></View></> : <Text style={s.emailHelp}>{radarError || (radar?.configured ? 'Не вдалося створити адресу. Спробуйте ще раз.' : 'Пересилання доступне з Subscription Radar Pro після налаштування поштового домену.')}</Text>}</View>}
        </>}
        {tab === 'scan' && <>
          <View style={s.eyebrow}><View style={s.liveDot}/><Text style={s.eyebrowText}>ПЕРЕВІРКА ПЕРЕД ОПЛАТОЮ</Text></View>
          <Text style={s.heading}>Спершу{ '\n' }перевірте. <Text style={s.headingAccent}>Потім</Text>{ '\n' }вирішуйте.</Text>
          <Text style={s.intro}>Знайдіть ціну, автопродовження й важливі умови до того, як натиснути «Купити».</Text>
          <View style={t.scanFormCard}>
            <View style={t.scanFormHeading}><View style={t.scanFormIcon}><ScanSearch size={19} color="#5e8b1c"/></View><View style={s.flex}><Text style={t.scanFormTitle}>Що перевіряємо?</Text><Text style={t.scanFormSubtitle}>Посилання на тариф або умови підписки</Text></View><View style={t.scanPublicBadge}><Text style={t.scanPublicBadgeText}>ПУБЛІЧНЕ</Text></View></View>
            <View style={[t.scanUrlField, scanUrlPreview && t.scanUrlFieldActive]}><Globe2 size={17} color={scanUrlPreview ? '#5e8b1c' : colors.muted}/><TextInput value={url} onChangeText={value => { setUrl(value); if (error) setError(''); }} placeholder="example.com/terms" placeholderTextColor="#9aa294" autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go" onSubmitEditing={() => void scan()} style={t.scanUrlInput}/>{url ? <Pressable onPress={() => { setUrl(''); setError(''); }} accessibilityLabel="Очистити посилання"><Text style={t.scanClear}>Очистити</Text></Pressable> : null}</View>
            {scanUrlPreview ? <View style={t.scanDetected}><ShieldCheck size={14} color="#638a2f"/><Text style={t.scanDetectedText} numberOfLines={1}>{scanUrlPreview.host}</Text><Text style={t.scanProtocol}>{scanUrlPreview.secure ? 'HTTPS · захищене з’єднання' : 'HTTP · незахищене з’єднання'}</Text></View> : <Text style={t.scanFieldHint}>Можна ввести адресу з https:// або без нього</Text>}
            <Pressable onPress={() => void scan()} disabled={busy} style={({ pressed }) => [t.scanSubmit, pressed && s.pressed, busy && s.disabled]}>{busy ? <><ActivityIndicator color={colors.ink}/><Text style={t.scanSubmitText}>Перевіряємо умови…</Text></> : <><Text style={t.scanSubmitText}>Почати перевірку</Text><ArrowUpRight size={18} color={colors.ink}/></>}</Pressable>
            <View style={t.scanPrivacy}><ShieldCheck size={13} color="#638a2f"/><Text style={t.scanPrivacyText}>Аналізуємо лише відкриту сторінку. Паролі та дані картки не потрібні.</Text></View>
          </View>
          <View style={t.scanExamplesHeading}><Text style={t.scanExamplesTitle}>Спробуйте на прикладі</Text><Text style={t.scanExamplesHint}>ПОСИЛАННЯ ДЛЯ ДЕМО</Text></View>
          <View style={t.scanExamples}><Pressable onPress={() => { setUrl('https://www.spotify.com/us/premium/'); setError(''); }} style={t.scanExampleCard}><View style={t.scanExampleIcon}><Sparkles size={16} color="#5e8b1c"/></View><View style={s.flex}><Text style={t.scanExampleTitle}>Spotify Premium</Text><Text style={t.scanExampleSubtitle}>Тариф і поновлення</Text></View><ArrowUpRight size={15} color={colors.muted}/></Pressable><Pressable onPress={() => { setUrl('https://www.apple.com/icloud/'); setError(''); }} style={t.scanExampleCard}><View style={t.scanExampleIcon}><Globe2 size={16} color="#5e8b1c"/></View><View style={s.flex}><Text style={t.scanExampleTitle}>iCloud+</Text><Text style={t.scanExampleSubtitle}>План і умови сервісу</Text></View><ArrowUpRight size={15} color={colors.muted}/></Pressable></View>
          {history[0] && !url && <Pressable style={t.scanRecent} onPress={() => { setReport(history[0]!.result); setUrl(history[0]!.result.url); }}><View style={t.scanRecentIcon}><Clock3 size={15} color="#5e8b1c"/></View><View style={s.flex}><Text style={t.scanRecentEyebrow}>ПОВЕРНУТИСЯ ДО ОСТАННЬОГО ЗВІТУ</Text><Text style={t.scanRecentTitle} numberOfLines={1}>{history[0].result.title || history[0].result.host}</Text></View><ArrowRight size={16} color={colors.muted}/></Pressable>}
          {error ? <View style={s.errorBox}><Text style={s.errorText}>{error}</Text></View> : null}
          {busy && <View style={t.scanLoading}><View style={t.scanLoadingIcon}><ActivityIndicator color="#5e8b1c"/></View><View style={s.flex}><Text style={t.scanLoadingTitle}>Аналізуємо сторінку</Text><Text style={t.scanLoadingBody}>Шукаємо ціни, продовження підписки й важливі умови.</Text></View></View>}
          {report && <View style={s.reportCard}><View style={s.reportTop}><View><Text style={s.label}>CLARITY SCORE</Text><Text style={s.score}>{report.score}<Text style={s.scoreDenom}>/100</Text></Text></View><View style={s.scoreBadge}><Text style={s.badgeText}>{report.score >= 75 ? 'Достатньо даних' : report.score >= 45 ? 'Є прогалини' : 'Мало даних'}</Text></View></View><Text style={s.reportTitle}>{report.title || report.host}</Text><Text style={s.host}>{report.host} · {report.wordCount ? `${report.wordCount.toLocaleString(locale)} слів` : 'Публічна сторінка'}</Text><Pressable onPress={() => void Linking.openURL(report.url)}><Text style={s.sourceLink} numberOfLines={1}>Відкрити першоджерело ↗</Text></Pressable><View style={s.divider}/><Text style={s.label}>ВЕРДИКТ B4Bill</Text><Text style={s.verdict}>{decision}</Text><Text style={s.body}>{report.verdict}</Text>{report.prices?.length > 0 && <><View style={s.divider}/><Text style={s.label}>ЗНАЙДЕНІ ЦІНИ</Text>{report.prices.map((price, i) => <Text key={`${price}-${i}`} style={s.price}>•  {price}</Text>)}</>}{report.findings?.length > 0 && <><View style={s.divider}/><Text style={s.label}>ВАЖЛИВІ УМОВИ · {report.findings.length}</Text>{report.findings.map((finding, i) => <View key={`${finding.title}-${i}`} style={s.finding}><View style={[s.findingDot, finding.severity === 'high' && { backgroundColor: colors.red }, finding.severity === 'medium' && { backgroundColor: colors.amber }]}/><View style={s.flex}><Text style={s.findingTitle}>{finding.title}</Text><Text style={s.body}>{finding.summary}</Text>{finding.evidence ? <Text style={s.evidence}>«{finding.evidence}»</Text> : null}{finding.sourceUrl ? <Pressable onPress={() => void Linking.openURL(finding.sourceUrl!)}><Text style={s.sourceLink}>Джерело доказу ↗</Text></Pressable> : null}<Text style={s.confidence}>Впевненість: {finding.confidence === 'high' ? 'висока' : finding.confidence === 'low' ? 'низька' : 'середня'}</Text></View></View>)}</>}{report.unknowns?.length ? <><View style={s.divider}/><Text style={s.label}>НЕ ВДАЛОСЯ ПІДТВЕРДИТИ</Text>{report.unknowns.map((item, i) => <Text key={`${item.title}-${i}`} style={s.body}>•  {item.title}: {item.summary}</Text>)}</> : null}{report.lockedCount ? <Text style={s.lockedNote}>Ще {report.lockedCount} умов доступні у повному звіті.</Text> : null}<Pressable style={s.plannerCta} onPress={() => { if (!user) { presentDialog('Увійдіть у B4Bill', 'Planner зберігає звіти у вашому акаунті.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Увійти', onPress: () => setTab('settings') }]); return; } if (access?.plan !== 'pro') { setTab('pro'); return; } void savePlanner(report.id, 'considering'); }}><Text style={s.plannerCtaText}>{planner.some(item => item.scan_id === report.id) ? 'Звіт уже в Planner' : 'Додати до Planner'}</Text><ArrowUpRight size={18} color={colors.ink}/></Pressable></View>}
          <View style={s.infoStrip}><Sparkles size={17} color="#729d2e"/><Text style={s.infoText}>Оцінка показує повноту знайденої інформації, а не надійність компанії.</Text></View>
        </>}
        {tab === 'history' && <>
          <View style={s.eyebrow}><View style={s.liveDot}/><Text style={s.eyebrowText}>ВАШ АРХІВ ПЕРЕВІРОК</Text></View>
          <Text style={s.heading}>Історія</Text>
          <Text style={s.intro}>Усі звіти в одному місці — повертайтеся до рішень, коли вам зручно.</Text>
          <View style={t.historyOverview}>
            <View style={t.historyOverviewTop}><View><Text style={t.historyOverline}>ОГЛЯД АРХІВУ</Text><Text style={t.historyOverviewTitle}>{history.length} {history.length === 1 ? 'перевірка' : history.length >= 2 && history.length <= 4 ? 'перевірки' : 'перевірок'}</Text></View><View style={t.historyOverviewIcon}><History size={19} color={colors.green}/></View></View>
            <View style={t.historyMetrics}><View style={t.historyMetric}><Text style={t.historyMetricValue}>{historyAverageScore}<Text style={t.historyMetricDenom}>/100</Text></Text><Text style={t.historyMetricLabel}>СЕРЕДНЯ ЯСНІСТЬ</Text></View><View style={t.historyMetricDivider}/><View style={t.historyMetric}><Text style={t.historyMetricValue}>{historyAttentionCount}</Text><Text style={t.historyMetricLabel}>ВАРТО ПЕРЕГЛЯНУТИ</Text></View></View>
            <Text style={t.historyOverviewHint}>{historyAttentionCount ? 'Звіти з низькою оцінкою або застереженням позначені нижче.' : 'Ваші звіти зібрані тут для швидкого повернення.'}</Text>
          </View>
          <View style={t.historySearchWrap}><Search size={17} color={colors.muted}/><TextInput value={historySearch} onChangeText={setHistorySearch} placeholder="Знайти сервіс, домен або умову" placeholderTextColor="#9aa294" autoCapitalize="none" autoCorrect={false} style={t.historySearchInput}/>{historySearch ? <Pressable onPress={() => setHistorySearch('')}><Text style={t.historyClear}>Очистити</Text></Pressable> : null}</View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={t.historyFilters}>
            {([['all', 'Усі звіти'], ['strong', 'Достатньо даних'], ['mixed', 'Є прогалини'], ['low', 'Мало даних']] as const).map(([key, label]) => <Pressable key={key} onPress={() => setHistoryFilter(key)} style={[t.historyFilter, historyFilter === key && t.historyFilterActive]}><Text style={[t.historyFilterText, historyFilter === key && t.historyFilterTextActive]}>{label}{key === 'all' ? ` · ${history.length}` : ''}</Text></Pressable>)}
          </ScrollView>
          {access && <View style={s.quotaCard}><Text style={s.quotaTitle}>Перевірки цього місяця</Text><Text style={s.quotaText}>{Math.max(access.limit - access.used, 0)} з {access.limit} залишилося</Text><View style={s.quotaTrack}><View style={[s.quotaFill, { width: `${Math.min(100, access.limit ? access.used / access.limit * 100 : 0)}%` }]}/></View></View>}
          {historyBusy && history.length === 0 ? <View style={s.loadingCard}><ActivityIndicator color={colors.ink}/><Text style={s.loadingText}>Завантажуємо історію…</Text></View> : historyError ? <View style={s.errorBox}><Text style={s.errorText}>{historyError}</Text><Pressable onPress={() => void loadHistory()}><Text style={s.link}>Спробувати ще раз</Text></Pressable></View> : history.length === 0 ? <View style={t.historyEmpty}><View style={t.historyEmptyIcon}><FileClock size={23} color="#709d27"/></View><Text style={t.historyEmptyTitle}>Ваш архів починається тут</Text><Text style={t.historyEmptyBody}>Після першої перевірки звіт з’явиться на цій сторінці, щоб ви могли легко повернутися до деталей.</Text><Pressable style={t.historyEmptyCta} onPress={() => setTab('scan')}><Text style={t.historyEmptyCtaText}>Перевірити умови</Text><ArrowUpRight size={16} color={colors.ink}/></Pressable></View> : filteredHistory.length === 0 ? <View style={t.historyEmpty}><View style={t.historyEmptyIcon}><Search size={21} color="#709d27"/></View><Text style={t.historyEmptyTitle}>Збігів немає</Text><Text style={t.historyEmptyBody}>Змініть запит або виберіть інший фільтр.</Text><Pressable onPress={() => { setHistorySearch(''); setHistoryFilter('all'); }}><Text style={s.link}>Скинути пошук і фільтри</Text></Pressable></View> : <>
            <View style={t.historyListHeading}><Text style={t.historyListTitle}>Звіти</Text><Text style={t.historyListMeta}>{filteredHistory.length} {filteredHistory.length === 1 ? 'результат' : 'результати'} · спочатку нові</Text></View>
            {filteredHistory.map(item => { const result = item.result; const band = historyScoreBand(result.score); const inPlanner = planner.some(entry => entry.scan_id === result.id); const checkedAt = new Date(item.createdAt); const dateLabel = Number.isNaN(checkedAt.getTime()) ? 'Дата невідома' : checkedAt.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }); const action = () => { if (!user) { presentDialog('Увійдіть у B4Bill', 'Planner зберігає ваші рішення у захищеному акаунті.', [{ text: 'Скасувати', style: 'cancel' }, { text: 'Увійти', onPress: () => setTab('settings') }]); return; } if (access?.plan !== 'pro') { setTab('pro'); return; } void savePlanner(result.id, 'considering'); }; return <View key={item.id} style={t.historyCard}>
              <Pressable style={t.historyCardMain} onPress={() => { setReport(result); setTab('scan'); }}>
                <View style={[t.historyScoreRing, band === 'low' && t.historyScoreRingLow, band === 'mixed' && t.historyScoreRingMixed]}><Text style={[t.historyScoreNumber, band === 'low' && t.historyScoreNumberLow]}>{result.score}</Text><Text style={t.historyScoreCaption}>SCORE</Text></View>
                <View style={t.historyCardInfo}><View style={t.historyCardMeta}><Text style={t.historyDate}>{dateLabel}</Text><View style={[t.historyStatusDot, band === 'low' && t.historyStatusDotLow, band === 'mixed' && t.historyStatusDotMixed]}/><Text style={t.historyStatus}>{historyDecisionLabel(result)}</Text></View><Text style={t.historyCardTitle} numberOfLines={2}>{result.title || result.host}</Text><Text style={t.historyHost} numberOfLines={1}>{result.host}</Text></View>
                <ArrowRight size={17} color={colors.muted}/>
              </Pressable>
              <View style={t.historyProgressTrack}><View style={[t.historyProgressFill, band === 'low' && t.historyProgressFillLow, band === 'mixed' && t.historyProgressFillMixed, { width: `${Math.max(4, Math.min(100, result.score))}%` }]}/></View>
              <Text style={t.historyVerdict} numberOfLines={2}>{result.verdict}</Text>
              <View style={t.historyCardFooter}><View style={t.historyDetailCounts}><ShieldCheck size={13} color={colors.muted}/><Text style={t.historyDetailText}>{result.findings?.length || 0} важливих умов</Text>{result.unknowns?.length ? <><View style={t.historyFooterDivider}/><CircleHelp size={13} color="#9a761e"/><Text style={t.historyDetailText}>{result.unknowns.length} невідомо</Text></> : null}</View><Pressable style={[t.historyPlannerButton, inPlanner && t.historyPlannerButtonAdded]} onPress={action}><Text style={[t.historyPlannerText, inPlanner && t.historyPlannerTextAdded]}>{inPlanner ? 'У Planner' : '＋ Planner'}</Text></Pressable></View>
            </View>; })}
          </>}
        </>}
        {tab === 'planner' && <>
          <View style={s.eyebrow}><View style={s.liveDot}/><Text style={s.eyebrowText}>ПЛАНИ ТА РІШЕННЯ</Text></View>
          <Text style={s.heading}>Planner</Text>
          <Text style={s.intro}>Поверніться до важливого вчасно — з нотатками, термінами й усією історією перевірки.</Text>
          {!user ? <View style={s.gateCard}><Text style={s.gateTitle}>Ваші рішення — у вашому акаунті</Text><Text style={s.gateBody}>Увійдіть, щоб зберігати Planner та синхронізувати його між пристроями.</Text><Pressable style={s.gateButton} onPress={() => setTab('settings')}><Text style={s.gateButtonText}>Увійти до B4Bill</Text></Pressable></View>
            : access?.plan !== 'pro' ? <View style={s.gateCard}><Text style={s.gateTitle}>Planner доступний у B4Bill Pro</Text><Text style={s.gateBody}>Плани рішень, нотатки та дати повернення синхронізуються у вашому акаунті.</Text><Pressable style={s.gateButton} onPress={() => setTab('pro')}><Text style={s.gateButtonText}>Переглянути Pro ↗</Text></Pressable></View>
            : plannerBusy && planner.length === 0 ? <View style={s.loadingCard}><ActivityIndicator color={colors.ink}/><Text style={s.loadingText}>Завантажуємо ваш Planner…</Text></View> : <>
              <View style={t.plannerHero}>
                <View style={t.plannerHeroTop}><View style={t.plannerHeroIcon}><FileClock size={19} color={colors.green}/></View><View style={t.plannerProBadge}><View style={t.savingsLiveDot}/><Text style={t.plannerProBadgeText}>B4Bill PRO</Text></View></View>
                <Text style={t.plannerHeroTitle}>Рішення без поспіху. І без забутих деталей.</Text>
                <Text style={t.plannerHeroBody}>Звіти, нотатки й дата наступного кроку — в одному особистому просторі.</Text>
                <View style={t.plannerStats}>
                  <View style={t.plannerStat}><Text style={t.plannerStatValue}>{plannerOpenCount}</Text><Text style={t.plannerStatLabel}>РОЗГЛЯДАЮ</Text></View>
                  <View style={t.plannerStatDivider}/>
                  <View style={t.plannerStat}><Text style={t.plannerStatValue}>{plannerUpcomingCount}</Text><Text style={t.plannerStatLabel}>З ДАТОЮ</Text></View>
                  <View style={t.plannerStatDivider}/>
                  <View style={t.plannerStat}><Text style={t.plannerStatValue}>{plannerDoneCount}</Text><Text style={t.plannerStatLabel}>ЗАВЕРШЕНО</Text></View>
                </View>
                <Pressable style={t.plannerHeroAction} onPress={() => setTab('scan')}><Text style={t.plannerHeroActionText}>Перевірити новий сервіс</Text><ArrowUpRight size={16} color={colors.ink}/></Pressable>
              </View>
              {plannerOverdueCount > 0 && <View style={t.plannerOverdueNotice}><Clock3 size={15} color="#8a651a"/><Text style={t.plannerOverdueText}>{plannerOverdueCount} {plannerOverdueCount === 1 ? 'рішення чекає' : 'рішення чекають'} на ваше повернення</Text></View>}
              <View style={t.plannerSearch}><Search size={17} color={colors.muted}/><TextInput value={plannerSearch} onChangeText={setPlannerSearch} placeholder="Знайти сервіс або нотатку" placeholderTextColor="#9aa294" autoCapitalize="none" style={t.plannerSearchInput}/>{plannerSearch ? <Pressable onPress={() => setPlannerSearch('')}><Text style={t.plannerSearchClear}>×</Text></Pressable> : null}</View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={t.plannerFilters}>
                {([{key:'all',label:'Усі рішення',count:planner.length},{key:'active',label:'Розглядаю',count:plannerOpenCount},{key:'upcoming',label:'З датою',count:plannerUpcomingCount},{key:'done',label:'Завершено',count:plannerDoneCount}] as const).map(option => <Pressable key={option.key} onPress={() => setPlannerFilter(option.key)} style={[t.plannerFilter, plannerFilter === option.key && t.plannerFilterActive]}><Text style={[t.plannerFilterText, plannerFilter === option.key && t.plannerFilterTextActive]}>{option.label}</Text><Text style={[t.plannerFilterCount, plannerFilter === option.key && t.plannerFilterCountActive]}>{option.count}</Text></Pressable>)}
              </ScrollView>
              <View style={t.plannerListHeading}><Text style={s.sectionTitle}>{plannerFilter === 'done' ? 'Завершені рішення' : plannerFilter === 'upcoming' ? 'Повернутися до' : 'Ваші рішення'}</Text><Text style={s.sectionKicker}>{filteredPlanner.length} ЗАПИСІВ</Text></View>
              {filteredPlanner.map(item => {
                const overdue = item.status === 'considering' && Boolean(item.review_at && item.review_at < todayKey);
                const dueToday = item.status === 'considering' && item.review_at === todayKey;
                const statusLabel = item.status === 'bought' ? 'Куплено' : item.status === 'rejected' ? 'Відмовився' : overdue ? 'Термін минув' : dueToday ? 'Сьогодні' : 'Розглядаю';
                return <View key={item.scan_id} style={t.plannerCard}>
                  <View style={t.plannerCardTop}><View style={t.plannerServiceMark}><Sparkles size={17} color="#628c2d"/></View><View style={s.flex}><Text style={t.plannerDomain}>{plannerHost(item.url)}</Text><Text style={t.plannerScore}>ЯСНІСТЬ · {item.score}/100</Text></View><Text style={[t.plannerBadge, item.status === 'bought' ? t.plannerBadgeBought : item.status === 'rejected' ? t.plannerBadgeRejected : overdue ? t.plannerBadgeOverdue : t.plannerBadgeOpen]}>{statusLabel}</Text></View>
                  <Text style={t.plannerTitle} numberOfLines={2}>{item.title || plannerHost(item.url)}</Text>
                  <View style={t.plannerScoreTrack}><View style={[t.plannerScoreFill, {width:`${Math.max(0,Math.min(100,item.score))}%`}]}/></View>
                  <Pressable style={t.plannerSource} onPress={() => void Linking.openURL(item.url)}><Text style={t.plannerSourceText}>Відкрити звіт і першоджерело</Text><ArrowUpRight size={13} color="#628c2d"/></Pressable>
                  {item.note ? <View style={t.plannerNoteBox}><Text style={t.plannerNoteLabel}>ВАША НОТАТКА</Text><Text style={t.plannerNote}>{item.note}</Text></View> : null}
                  {item.review_at ? <View style={[t.plannerDueRow, overdue && t.plannerDueRowOverdue]}><CalendarDays size={15} color={overdue ? '#8a651a' : '#628c2d'}/><Text style={[t.plannerDueText, overdue && t.plannerDueTextOverdue]}>{overdue ? 'Планували повернутися' : 'Повернутися'} · {new Date(`${item.review_at}T12:00:00`).toLocaleDateString(locale, { day:'numeric', month:'long', year:'numeric' })}</Text></View> : <Text style={t.plannerNoDate}>Дата повернення не встановлена</Text>}
                  {editingPlannerId === item.scan_id && <View style={t.plannerEdit}><Text style={t.plannerEditLabel}>НОТАТКА ДО РІШЕННЯ</Text><TextInput value={plannerNote} onChangeText={setPlannerNote} placeholder="Що хочете пам’ятати?" placeholderTextColor="#9aa294" multiline maxLength={500} style={t.plannerNoteInput}/><Text style={t.plannerEditLabel}>ДАТА ПОВЕРНЕННЯ</Text><TextInput value={plannerDate} onChangeText={setPlannerDate} placeholder="РРРР-ММ-ДД" placeholderTextColor="#9aa294" autoCapitalize="none" style={t.plannerDateInput}/><View style={t.plannerEditActions}><Pressable style={t.plannerSaveButton} onPress={() => void savePlanner(item.scan_id, item.status, plannerNote, plannerDate)}><Text style={t.plannerSaveText}>Зберегти зміни</Text></Pressable><Pressable style={t.plannerCancelButton} onPress={() => setEditingPlannerId(null)}><Text style={t.plannerCancelText}>Скасувати</Text></Pressable></View></View>}
                  <View style={t.plannerCardActions}>
                    {item.status === 'considering' ? <><Pressable style={t.plannerCompleteButton} onPress={() => void savePlanner(item.scan_id, 'bought', item.note, item.review_at || '')}><Text style={t.plannerCompleteText}>Купив</Text></Pressable><Pressable style={t.plannerDeclineButton} onPress={() => void savePlanner(item.scan_id, 'rejected', item.note, item.review_at || '')}><Text style={t.plannerDeclineText}>Відмовився</Text></Pressable></> : <Pressable style={t.plannerReopenButton} onPress={() => void savePlanner(item.scan_id, 'considering', item.note, item.review_at || '')}><Text style={t.plannerReopenText}>Повернути до розгляду</Text></Pressable>}
                  </View>
                  <View style={t.plannerUtilityActions}><Pressable style={t.plannerUtilityButton} onPress={() => { setEditingPlannerId(item.scan_id); setPlannerNote(item.note); setPlannerDate(item.review_at || ''); }}><PencilLine size={14} color={colors.muted}/><Text style={t.plannerUtilityText}>Редагувати</Text></Pressable><Pressable style={t.plannerUtilityButton} onPress={() => void savePlanner(item.scan_id, item.status, item.note, localDateKeyAfter(3))}><TimerReset size={14} color="#628c2d"/><Text style={t.plannerSnoozeText}>Через 3 дні</Text></Pressable><Pressable style={t.plannerDeleteButton} onPress={() => presentDialog('Видалити зі Planner?', item.title, [{text:'Скасувати',style:'cancel'},{text:'Видалити',style:'destructive',onPress:()=>void deletePlanner(item.scan_id)}])}><Text style={t.plannerDeleteText}>Видалити</Text></Pressable></View>
                </View>;
              })}
              {filteredPlanner.length === 0 && (planner.length === 0 ? <View style={t.plannerEmpty}><View style={t.plannerEmptyIcon}><FileClock size={21} color="#628c2d"/></View><Text style={t.plannerEmptyTitle}>Почніть із будь-якого звіту</Text><Text style={t.plannerEmptyBody}>Додайте його до Planner, занотуйте важливе й оберіть день, коли повернутися до рішення.</Text><Pressable style={t.plannerEmptyAction} onPress={() => setTab('history')}><Text style={t.plannerEmptyActionText}>Відкрити історію перевірок</Text><ArrowRight style={t.plannerEmptyActionArrow} size={15} color={colors.ink}/></Pressable></View> : <View style={t.plannerEmptyFilter}><Text style={t.plannerEmptyTitle}>Нічого не знайдено</Text><Text style={t.plannerEmptyBody}>Спробуйте інший фільтр або змініть пошук.</Text><Pressable onPress={() => {setPlannerFilter('all');setPlannerSearch('');}}><Text style={t.plannerEmptyActionText}>Очистити фільтри</Text></Pressable></View>)}
            </>}
          {plannerError ? <View style={s.errorBox}><Text style={s.errorText}>{plannerError}</Text><Pressable onPress={() => void loadPlanner()}><Text style={s.link}>Спробувати ще раз</Text></Pressable></View> : null}
        </>}
        {tab === 'settings' && <>
          <View style={s.eyebrow}><ShieldCheck size={13} color="#628c2d"/><Text style={s.eyebrowText}>ВАШ ПРОСТІР B4Bill</Text></View>
          <Text style={s.heading}>Акаунт</Text>
          <Text style={s.intro}>Керуйте профілем, приватністю та тим, як B4Bill працює на ваших пристроях.</Text>

          <View style={s.accountHero}>
            <View style={s.accountHeroTop}>
              <View style={s.accountAvatarLarge}><UserRound size={25} color={colors.ink} strokeWidth={2}/></View>
              <View style={s.flex}>
                <Text style={s.accountHeroEyebrow}>{user ? 'ОСОБИСТИЙ ПРОФІЛЬ' : 'ГОСТЬОВИЙ РЕЖИМ'}</Text>
                <Text style={s.accountHeroName} numberOfLines={1}>{user?.email || 'Ваш простір підписок'}</Text>
                <Text style={s.accountHeroMeta}>{user ? (user.emailVerified ? 'Email підтверджено · синхронізація доступна' : 'Підтвердіть email для можливостей Pro') : 'Дані та історія поки зберігаються на цьому пристрої'}</Text>
              </View>
            </View>
            <View style={s.accountPlanLine}>
              <View style={s.accountPlanBadge}><Sparkles size={13} color={colors.green}/><Text style={s.accountPlanBadgeText}>{access?.plan === 'pro' ? 'B4Bill PRO' : access?.plan === 'one' ? 'РАЗОВИЙ ДОСТУП' : 'B4Bill FREE'}</Text></View>
              <Text style={s.accountPlanHint}>{user ? 'План і ліміти' : 'Увійдіть, щоб синхронізувати дані'}</Text>
            </View>
            {access && <><View style={s.accountQuotaTrack}><View style={[s.accountQuotaFill,{width:`${Math.min(100,access.limit ? access.used/access.limit*100 : 0)}%`}]}/></View><Text style={s.accountQuotaText}>{Math.max(0,access.limit-access.used)} безкоштовних перевірок залишилося цього періоду</Text></>}
          </View>

          <View style={s.accountStats}>
            <Pressable style={s.accountStat} onPress={() => setTab('history')}><Text style={s.accountStatValue}>{history.length}</Text><Text style={s.accountStatLabel}>перевірок</Text></Pressable>
            <Pressable style={s.accountStat} onPress={() => setTab('planner')}><Text style={s.accountStatValue}>{planner.length}</Text><Text style={s.accountStatLabel}>рішень</Text></Pressable>
            <Pressable style={s.accountStat} onPress={() => setTab('savings')}><Text style={s.accountStatValue}>{savings?.summary.entryCount || 0}</Text><Text style={s.accountStatLabel}>заощаджень</Text></Pressable>
          </View>

          <View style={s.accountSectionHeading}><Text style={s.accountSectionTitle}>Швидкий доступ</Text><Text style={s.accountSectionMeta}>ВАШІ ІНСТРУМЕНТИ</Text></View>
          <View style={s.accountQuickGrid}>
            <Pressable style={s.accountQuickCard} onPress={() => setTab('subscriptions')}><View style={s.accountQuickIcon}><WalletCards size={19} color="#5e8b1c"/></View><Text style={s.accountQuickTitle}>Підписки</Text><Text style={s.accountQuickBody}>Суми, дати й нагадування</Text><ArrowUpRight size={15} color={colors.muted} style={s.accountQuickArrow}/></Pressable>
            <Pressable style={s.accountQuickCard} onPress={() => setTab('history')}><View style={s.accountQuickIcon}><History size={19} color="#5e8b1c"/></View><Text style={s.accountQuickTitle}>Мої перевірки</Text><Text style={s.accountQuickBody}>Звіти та рішення</Text><ArrowUpRight size={15} color={colors.muted} style={s.accountQuickArrow}/></Pressable>
          </View>

          {!user ? <View style={s.formCard}>
            <View style={s.accountCardHeading}><View style={s.accountSectionIcon}><ShieldCheck size={17} color="#5e8b1c"/></View><View style={s.flex}><Text style={s.accountSectionTitle}>Увійти до B4Bill</Text><Text style={s.accountSectionMeta}>Синхронізуйте ручні підписки між пристроями</Text></View></View>
            <TextInput value={loginEmail} onChangeText={setLoginEmail} placeholder="Email" placeholderTextColor="#9aa294" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" style={[s.input,s.accountInput]}/>
            <TextInput value={loginPassword} onChangeText={setLoginPassword} placeholder="Пароль" placeholderTextColor="#9aa294" secureTextEntry textContentType="password" style={[s.input,s.accountInput]}/>
            {authError ? <View style={s.errorBox}><Text style={s.errorText}>{authError}</Text></View> : null}
            <Pressable onPress={() => void logIn()} disabled={authBusy} style={[s.primary,s.accountPrimary,authBusy && s.disabled]}>{authBusy ? <ActivityIndicator color={colors.ink}/> : <><Text style={s.primaryText}>Увійти до акаунта</Text><ArrowUpRight size={18} color={colors.ink}/></>}</Pressable>
            <Pressable style={s.accountSignup} onPress={() => void Linking.openURL(`${cleanBase(apiBase)}/?signup=1`)}><Text style={s.accountSignupText}>Ще не маєте профілю? <Text style={s.accountSignupStrong}>Створити акаунт →</Text></Text></Pressable>
          </View> : <View style={s.accountIdentityCard}>
            <View style={s.accountCardHeading}><View style={s.accountSectionIcon}><ShieldCheck size={17} color="#5e8b1c"/></View><View style={s.flex}><Text style={s.accountSectionTitle}>Безпека акаунта</Text><Text style={s.accountSectionMeta}>Сесія зберігається в захищеному сховищі пристрою</Text></View><View style={s.accountVerified}><Text style={s.accountVerifiedText}>{user.emailVerified ? 'ЗАХИЩЕНО' : 'ПЕРЕВІРТЕ EMAIL'}</Text></View></View>
            <View style={s.accountDivider}/><Text style={s.accountEmail}>{user.email}</Text>
            <Pressable onPress={() => void logOut()} style={s.accountLogout}><Text style={s.logoutText}>Вийти з акаунта</Text></Pressable>
          </View>}

          <RegionSettings region={region} locale={locale} onRegion={(code) => void chooseRegion(code)} onLocale={(value) => void chooseLocale(value)}/>

          <View style={s.accountSectionHeading}><Text style={s.accountSectionTitle}>Приватність і дані</Text><Text style={s.accountSectionMeta}>ВИ КОНТРОЛЮЄТЕ СВОЇ ДАНІ</Text></View>
          <View style={s.accountActionCard}>
            <Pressable style={s.accountActionRow} onPress={() => void Linking.openURL(`${TRUSTED_API_ORIGIN}/privacy`)}><View style={s.accountActionIcon}><ShieldCheck size={17} color="#5e8b1c"/></View><View style={s.flex}><Text style={s.accountActionTitle}>Політика приватності</Text><Text style={s.accountActionBody}>Що зберігається та як захищається</Text></View><ArrowUpRight size={16} color={colors.muted}/></Pressable>
            <View style={s.accountDivider}/>
            <Pressable style={s.accountActionRow} onPress={() => void Linking.openURL(`${TRUSTED_API_ORIGIN}/dashboard#account-data-heading`)}><View style={s.accountActionIcon}><Globe2 size={17} color="#5e8b1c"/></View><View style={s.flex}><Text style={s.accountActionTitle}>Експорт або видалення даних</Text><Text style={s.accountActionBody}>Завантажте копію або видаліть акаунт</Text></View><ArrowUpRight size={16} color={colors.muted}/></Pressable>
          </View>

          <Pressable style={s.accountDisclosure} onPress={() => setApiSettingsOpen(value=>!value)}><View style={s.accountActionIcon}><Settings2 size={17} color="#5e8b1c"/></View><View style={s.flex}><Text style={s.accountActionTitle}>Діагностика підключення</Text><Text style={s.accountActionBody}>Розширені налаштування сервера</Text></View><Text style={s.accountDisclosureArrow}>{apiSettingsOpen ? '−' : '+'}</Text></Pressable>
          {apiSettingsOpen && <View style={s.formCard}>
            <Text style={s.label}>АДРЕСА API</Text><TextInput value={apiBase} onChangeText={setApiBase} placeholder="https://sift-app.sift-vova445.workers.dev" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={[s.input,s.accountInput]}/>
            <Pressable onPress={() => void saveApi()} style={[s.primary,s.accountPrimary]}><Text style={s.primaryText}>Зберегти підключення</Text><ArrowUpRight size={18} color={colors.ink}/></Pressable>
            <Text style={s.deviceNote}>ID пристрою: {deviceId ? `${deviceId.slice(0,8)}…${deviceId.slice(-4)}` : 'готуємо…'}. Використовується для локального ліміту перевірок.</Text>
          </View>}

          <View style={s.accountFooter}><CircleHelp size={15} color="#729d2e"/><Text style={s.accountFooterText}>B4Bill допомагає розуміти умови сервісів. Керування підпискою або скасування оплати виконується безпосередньо у відповідного сервісу.</Text></View>
        </>}
      </ScrollView>
    </KeyboardAvoidingView>
    <View style={s.tabbar}>{([{key:'home',Icon:House,label:'Огляд'},{key:'scan',Icon:ScanSearch,label:'Скан'},{key:'history',Icon:History,label:'Історія'},{key:'planner',Icon:FileClock,label:'Planner'},{key:'savings',Icon:WalletCards,label:'Збережено'},{key:'settings',Icon:Settings2,label:'Акаунт'}] as const).map(({key,Icon,label}) => <Pressable key={key} onPress={() => setTab(key)} style={[s.tab, tab === key && s.tabSelected]} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: tab === key }}><Icon size={20} color={tab === key ? '#5e8b1c' : '#687363'} strokeWidth={tab === key ? 2.4 : 1.9}/><Text style={[s.tabLabel, tab === key && s.tabActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>{label}</Text></Pressable>)}</View>
    <CustomDialog request={dialog} onClose={() => setDialog(null)} />
  </SafeAreaView>;
}

const s = StyleSheet.create({
  homeActions: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 }, homePrimary: { flex: 1, minHeight: 54, borderRadius: 17, backgroundColor: colors.green, paddingHorizontal: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, homeSecondary: { minHeight: 54, borderRadius: 17, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 7 }, homeSecondaryText: { color: colors.ink, fontSize: 10, fontWeight: '700' }, sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 26, marginBottom: 12 }, sectionTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' }, sectionKicker: { color: colors.muted, fontSize: 8, fontWeight: '800', letterSpacing: 1 }, nextChargeCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 15, marginTop: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 20, backgroundColor: colors.white, shadowColor: colors.ink, shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 1 }, nextChargeIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' }, nextChargeEyebrow: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .8 }, nextChargeName: { color: colors.ink, fontSize: 14, fontWeight: '900', marginTop: 4 }, nextChargeMeta: { color: colors.muted, fontSize: 8, marginTop: 3 }, nextChargeEnd: { alignItems: 'flex-end', gap: 6 }, nextChargeAmount: { color: colors.ink, fontSize: 11, fontWeight: '900' }, summaryCard: { backgroundColor: colors.ink, borderRadius: 25, padding: 21, shadowColor: colors.ink, shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 9 }, elevation: 5 }, summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, summaryLabel: { color: '#aeb8a7', fontSize: 9, fontWeight: '800', letterSpacing: 1.2 }, summaryCount: { color: colors.green, fontSize: 32, lineHeight: 38, fontWeight: '800', marginTop: 4 }, summaryUnit: { color: '#d4dace', fontSize: 12, fontWeight: '500' }, summaryIcon: { width: 39, height: 39, borderRadius: 20, backgroundColor: '#2c3927', alignItems: 'center', justifyContent: 'center' }, summaryIconText: { color: colors.green, fontSize: 21, fontWeight: '700' }, summaryFooter: { marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#3d493a', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, summaryFooterText: { color: '#d4dace', fontSize: 11 }, summaryLink: { color: colors.green, fontSize: 10, fontWeight: '700' }, emailPanel: { marginTop: 10, padding: 12, borderRadius: 13, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white }, emailAddress: { color: colors.ink, fontSize: 13, fontWeight: '800', marginTop: 7 }, emailHelp: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 7 }, emailPrivacy: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 7 }, createAddressButton: { marginTop: 10, height: 40, borderRadius: 10, paddingHorizontal: 11, backgroundColor: colors.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, createAddressText: { color: colors.ink, fontSize: 10, fontWeight: '800' }, reminderRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12, marginTop: 12 }, reminderTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' }, reminderBody: { color: colors.muted, fontSize: 9, marginTop: 3 }, toggleTrack: { width: 39, height: 22, borderRadius: 12, backgroundColor: '#d7ddd1', padding: 3, justifyContent: 'center' }, toggleOn: { backgroundColor: '#7fab38' }, toggleKnob: { width: 16, height: 16, borderRadius: 9, backgroundColor: colors.white }, toggleKnobOn: { alignSelf: 'flex-end' }, chargeRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line }, chargeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#87b936' }, chargeName: { color: colors.ink, fontSize: 12, fontWeight: '800' }, chargeDate: { color: colors.muted, fontSize: 10, marginTop: 3 }, chargeAmount: { color: colors.ink, fontSize: 11, fontWeight: '700' }, emptyInline: { color: colors.muted, fontSize: 11, paddingVertical: 12 }, recommendation: { backgroundColor: '#edf3e5', borderRadius: 14, padding: 13, marginTop: 11 }, recommendationEyebrow: { color: '#6c922e', fontSize: 8, fontWeight: '900', letterSpacing: 1.3 }, recommendationText: { color: '#45503f', fontSize: 12, lineHeight: 18, marginTop: 5 }, connectCard: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 22, padding: 18, shadowColor: colors.ink, shadowOpacity: 0.045, shadowRadius: 15, shadowOffset: { width: 0, height: 6 }, elevation: 2 }, connectHeader: { flexDirection: 'row', gap: 11, alignItems: 'center' }, connectIcon: { width: 35, height: 35, borderRadius: 18, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, connectIconText: { color: '#6b9828', fontSize: 17 }, connectTitle: { color: colors.ink, fontSize: 13, fontWeight: '800' }, connectBody: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 }, connectButton: { height: 42, marginTop: 12, borderRadius: 10, paddingHorizontal: 12, backgroundColor: colors.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, connectButtonText: { color: colors.ink, fontSize: 11, fontWeight: '800' }, sourceCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 14, marginBottom: 9, shadowColor: colors.ink, shadowOpacity: 0.03, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 1 }, sourceIcon: { width: 32, height: 32, borderRadius: 17, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, sourceIconMuted: { width: 32, height: 32, borderRadius: 17, backgroundColor: '#f1f2ef', alignItems: 'center', justifyContent: 'center' }, sourceEmoji: { color: '#669222', fontSize: 15, fontWeight: '700' }, sourceEmojiMuted: { color: '#737b70', fontSize: 14, fontWeight: '800' }, sourceTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' }, sourceBody: { color: colors.muted, fontSize: 9, lineHeight: 13, marginTop: 3 }, sourceStatus: { color: '#5c871d', fontSize: 7, fontWeight: '900', letterSpacing: .6 }, soonBadge: { color: '#81887d', fontSize: 7, fontWeight: '900', letterSpacing: .7 }, dataDisclaimer: { color: '#81887d', fontSize: 9, lineHeight: 14, marginTop: 3, marginBottom: 5 },
  plannerCta: { marginTop: 18, height: 48, borderRadius: 12, backgroundColor: colors.green, paddingHorizontal: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, plannerCtaText: { color: colors.ink, fontSize: 13, fontWeight: '800' }, gateCard: { padding: 18, backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 18 }, gateTitle: { color: colors.ink, fontSize: 17, lineHeight: 22, fontWeight: '800' }, gateBody: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 8 }, gateButton: { marginTop: 14, borderRadius: 11, backgroundColor: colors.green, paddingHorizontal: 14, paddingVertical: 12, alignSelf: 'flex-start' }, gateButtonText: { color: colors.ink, fontSize: 12, fontWeight: '800' }, plannerCard: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 21, padding: 18, marginBottom: 12, shadowColor: colors.ink, shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 1 }, plannerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }, plannerTitle: { color: colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '800' }, statusBadge: { borderRadius: 16, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden', fontSize: 9, fontWeight: '800' }, statusBought: { backgroundColor: '#e8f4d6', color: '#4b7316' }, statusRejected: { backgroundColor: '#f9e9e6', color: '#a94739' }, statusConsidering: { backgroundColor: '#f5f0df', color: '#8a651a' }, plannerNote: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 11 }, plannerDate: { color: '#739d2b', fontSize: 11, fontWeight: '700', marginTop: 8 }, editPlanner: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 12, paddingTop: 12 }, noteInput: { minHeight: 72, textAlignVertical: 'top', padding: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 11, color: colors.ink, backgroundColor: '#fafbf8', marginBottom: 10 }, actionRow: { flexDirection: 'row', gap: 7, marginTop: 10 }, statusButton: { flex: 1, alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 9, paddingVertical: 8 }, selectedStatus: { flex: 1, alignItems: 'center', borderWidth: 1, borderColor: '#8fbe3f', backgroundColor: '#eff7e2', borderRadius: 9, paddingVertical: 8 }, statusButtonText: { color: colors.ink, fontSize: 9, fontWeight: '700' }, smallPrimary: { borderRadius: 9, backgroundColor: colors.green, paddingHorizontal: 13, paddingVertical: 9 }, smallPrimaryText: { color: colors.ink, fontSize: 11, fontWeight: '800' }, smallSecondary: { borderRadius: 9, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 13, paddingVertical: 9 }, smallSecondaryText: { color: colors.muted, fontSize: 11, fontWeight: '700' }, removeButton: { borderRadius: 9, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: '#fff0ed' }, removeButtonText: { color: colors.red, fontSize: 11, fontWeight: '700' }, accountHero: { backgroundColor: colors.ink, borderRadius: 26, padding: 20, marginBottom: 12, shadowColor: colors.ink, shadowOpacity: 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: 9 }, elevation: 5 }, accountHeroTop: { flexDirection: 'row', alignItems: 'center', gap: 13 }, accountAvatarLarge: { width: 54, height: 54, borderRadius: 19, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }, accountHeroEyebrow: { color: '#aab5a3', fontSize: 8, fontWeight: '900', letterSpacing: 1.25 }, accountHeroName: { color: colors.white, fontSize: 16, fontWeight: '800', marginTop: 4 }, accountHeroMeta: { color: '#c4cebd', fontSize: 10, lineHeight: 15, marginTop: 3 }, accountPlanLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 }, accountPlanBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20, backgroundColor: '#2c3927' }, accountPlanBadgeText: { color: colors.green, fontSize: 8, fontWeight: '900', letterSpacing: .8 }, accountPlanHint: { color: '#c2caba', fontSize: 9, fontWeight: '600' }, accountQuotaTrack: { height: 5, borderRadius: 5, overflow: 'hidden', backgroundColor: '#394538', marginTop: 12 }, accountQuotaFill: { height: '100%', borderRadius: 5, backgroundColor: colors.green }, accountQuotaText: { color: '#aab5a3', fontSize: 9, marginTop: 7 }, accountStats: { flexDirection: 'row', gap: 8, marginTop: 2, marginBottom: 20 }, accountStat: { flex: 1, minHeight: 72, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18 }, accountStatValue: { color: colors.ink, fontSize: 21, fontWeight: '900', letterSpacing: -.6 }, accountStatLabel: { color: colors.muted, fontSize: 9, fontWeight: '700', marginTop: 2 }, accountSectionHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 9, marginBottom: 10 }, accountSectionTitle: { color: colors.ink, fontSize: 15, fontWeight: '900', letterSpacing: -.3 }, accountSectionMeta: { color: colors.muted, fontSize: 8, lineHeight: 13 }, accountQuickGrid: { flexDirection: 'row', gap: 10, marginBottom: 12 }, accountQuickCard: { flex: 1, minHeight: 132, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white }, accountQuickIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center', marginBottom: 12 }, accountQuickTitle: { color: colors.ink, fontSize: 12, fontWeight: '900' }, accountQuickBody: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 4, paddingRight: 8 }, accountQuickArrow: { position: 'absolute', right: 13, top: 14 }, accountCardHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 13 }, accountSectionIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, accountInput: { minHeight: 52 }, accountPrimary: { minHeight: 53, borderRadius: 16 }, accountSignup: { alignItems: 'center', paddingTop: 13 }, accountSignupText: { color: colors.muted, fontSize: 10 }, accountSignupStrong: { color: '#5e8b1c', fontWeight: '900' }, accountIdentityCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 22, padding: 17, marginBottom: 13 }, accountVerified: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 20, backgroundColor: '#edf4e2' }, accountVerifiedText: { color: '#567e24', fontSize: 7, fontWeight: '900' }, accountDivider: { height: 1, backgroundColor: colors.line, marginVertical: 12 }, accountLogout: { alignSelf: 'flex-start', paddingVertical: 6 }, accountActionCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 20, paddingHorizontal: 14, marginBottom: 12 }, accountActionRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 11 }, accountActionIcon: { width: 35, height: 35, borderRadius: 12, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, accountActionTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' }, accountActionBody: { color: colors.muted, fontSize: 9, marginTop: 3 }, accountDisclosure: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 14, marginBottom: 10, borderRadius: 19, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white }, accountDisclosureArrow: { color: colors.muted, fontSize: 19, fontWeight: '700' }, accountFooter: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 6, marginBottom: 8, padding: 13, borderRadius: 16, backgroundColor: '#edf2e7' }, accountFooterText: { flex: 1, color: '#5e6956', fontSize: 9, lineHeight: 14 }, accountEmail: { color: colors.ink, fontSize: 15, fontWeight: '700' }, logoutButton: { alignSelf: 'flex-start', marginTop: 14, paddingVertical: 8 }, logoutText: { color: colors.red, fontSize: 12, fontWeight: '700' },
  safe: { flex: 1, backgroundColor: colors.paper, paddingTop: Platform.OS === 'android' ? 34 : 6 }, flex: { flex: 1 }, exampleLabel: { color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.1, marginTop: 18, marginBottom: 9 }, exampleRow: { flexDirection: 'row', gap: 8 }, exampleChip: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9 }, exampleText: { color: colors.ink, fontSize: 11, fontWeight: '700' }, searchInput: { height: 54, borderWidth: 1, borderColor: colors.line, borderRadius: 17, paddingHorizontal: 16, backgroundColor: colors.white, color: colors.ink, marginBottom: 14, fontSize: 14 }, quotaCard: { backgroundColor: '#edf2e7', borderRadius: 19, padding: 17, marginBottom: 15 }, quotaTitle: { color: colors.ink, fontWeight: '800', fontSize: 12 }, quotaText: { color: colors.muted, fontSize: 11, marginTop: 4 }, quotaTrack: { height: 5, borderRadius: 5, backgroundColor: '#d7e1ce', marginTop: 10, overflow: 'hidden' }, quotaFill: { height: 5, backgroundColor: '#87b936', borderRadius: 5 }, sourceLink: { color: colors.green, fontSize: 11, fontWeight: '700', marginTop: 8 }, evidence: { color: '#e3e8df', fontSize: 11, lineHeight: 17, fontStyle: 'italic', marginTop: 7 }, confidence: { color: '#99a593', fontSize: 10, marginTop: 5 }, lockedNote: { color: '#e4c37d', fontSize: 11, lineHeight: 16, marginTop: 13 }, topbar: { marginHorizontal: 18, marginTop: 8, marginBottom: 7, minHeight: 66, paddingHorizontal: 17, paddingVertical: 12, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', shadowColor: colors.ink, shadowOpacity: 0.035, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 1 }, brandLockup: { flexDirection: 'row', alignItems: 'center', gap: 7 }, brandIcon: { width: 35, height: 32 }, wordmark: { color: colors.ink, fontSize: 27, lineHeight: 29, fontWeight: '900', letterSpacing: -1.6 }, dot: { color: '#83bd2a' }, tagline: { marginTop: 3, color: colors.muted, fontSize: 8, letterSpacing: 1.45, fontWeight: '800' }, topbarActions: { flexDirection: 'row', alignItems: 'center', gap: 9 }, headerPlan: { minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, borderRadius: 16, backgroundColor: '#edf4e2' }, headerPlanDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#7caf2b' }, headerPlanText: { color: '#587d2b', fontSize: 8, fontWeight: '900', letterSpacing: .7 }, avatar: { width: 42, height: 42, borderRadius: 22, borderWidth: 3, borderColor: '#edf4e2', backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' }, avatarText: { fontWeight: '900', color: colors.ink, fontSize: 15 }, content: { paddingHorizontal: 21, paddingTop: 5, paddingBottom: 42 }, eyebrow: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', marginTop: 13, marginBottom: 16, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 20, backgroundColor: '#edf2e7' }, liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#7caf2b', marginRight: 8 }, eyebrowText: { fontSize: 10, fontWeight: '800', letterSpacing: 1.6, color: colors.muted }, heading: { color: colors.ink, fontSize: 39, lineHeight: 43, letterSpacing: -1.8, fontWeight: '900', marginBottom: 13 }, headingAccent: { color: '#709d27' }, intro: { color: colors.muted, fontSize: 15, lineHeight: 23, marginBottom: 23, maxWidth: 360 }, formCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 23, padding: 19, shadowColor: '#303b27', shadowOpacity: 0.055, shadowRadius: 18, shadowOffset: { width: 0, height: 7 }, elevation: 2 }, label: { color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.25, marginBottom: 11 }, input: { height: 51, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fafbf8', borderRadius: 12, paddingHorizontal: 13, color: colors.ink, fontSize: 14, marginBottom: 11 }, primary: { height: 51, borderRadius: 12, backgroundColor: colors.green, paddingHorizontal: 15, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, pressed: { opacity: 0.8 }, disabled: { opacity: 0.65 }, primaryText: { color: colors.ink, fontSize: 14, fontWeight: '800' }, arrow: { color: colors.ink, fontSize: 20, fontWeight: '700' }, footnote: { color: '#687363', fontSize: 10, textAlign: 'center', marginTop: 12 }, errorBox: { backgroundColor: '#fff0ed', borderRadius: 17, padding: 16, marginTop: 14, borderWidth: 1, borderColor: '#f3d9d3' }, errorText: { color: colors.red, fontSize: 13, lineHeight: 19 }, loadingCard: { padding: 20, alignItems: 'center', gap: 12 }, loadingText: { color: colors.muted, fontSize: 13, textAlign: 'center' }, reportCard: { backgroundColor: colors.ink, borderRadius: 25, padding: 21, marginTop: 20, shadowColor: colors.ink, shadowOpacity: 0.18, shadowRadius: 20, shadowOffset: { width: 0, height: 9 }, elevation: 5 }, reportTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, score: { color: colors.green, fontSize: 38, fontWeight: '800', letterSpacing: -2 }, scoreDenom: { color: '#a3ae9c', fontSize: 14, letterSpacing: 0 }, scoreBadge: { backgroundColor: '#2b3925', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20 }, badgeText: { color: colors.green, fontSize: 10, fontWeight: '700' }, reportTitle: { color: colors.white, fontSize: 18, lineHeight: 23, fontWeight: '700', marginTop: 11 }, host: { color: '#a9b2a3', fontSize: 12, marginTop: 3 }, divider: { height: 1, backgroundColor: '#394438', marginVertical: 15 }, verdict: { color: colors.green, fontSize: 17, fontWeight: '800', marginBottom: 5 }, body: { color: '#c3cabd', fontSize: 12, lineHeight: 18, marginTop: 3 }, price: { color: colors.white, fontSize: 13, marginTop: 7 }, finding: { flexDirection: 'row', gap: 10, marginTop: 12 }, findingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green, marginTop: 5 }, findingTitle: { color: colors.white, fontSize: 13, fontWeight: '700' }, infoStrip: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginTop: 18, padding: 14, backgroundColor: '#edf2e7', borderRadius: 14 }, infoIcon: { color: '#729d2e', fontWeight: '900', fontSize: 16 }, infoText: { color: '#5e6956', fontSize: 11, lineHeight: 17, flex: 1 }, tabbar: { marginHorizontal: 13, marginBottom: Platform.OS === 'android' ? 24 : 8, paddingHorizontal: 4, paddingTop: 8, paddingBottom: Platform.OS === 'ios' ? 8 : 10, borderRadius: 24, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, flexDirection: 'row', justifyContent: 'space-around', shadowColor: colors.ink, shadowOpacity: 0.10, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 8 }, tab: { flex: 1, minWidth: 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 3, marginHorizontal: 1, borderRadius: 17, paddingVertical: 4, paddingHorizontal: 1 }, tabSelected: { backgroundColor: '#edf4e2' }, tabIcon: { color: '#687363', fontSize: 20, lineHeight: 23 }, tabLabel: { color: '#687363', fontSize: 9, fontWeight: '700', textAlign: 'center', includeFontPadding: false }, tabActive: { color: '#5e8b1c', fontWeight: '800' }, emptyCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 20, alignItems: 'flex-start' }, emptyIcon: { color: '#77a72d', fontSize: 28, marginBottom: 5 }, link: { color: '#648f22', fontSize: 12, fontWeight: '800', marginTop: 17 }, historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, backgroundColor: colors.white, borderRadius: 19, borderWidth: 1, borderColor: colors.line, marginBottom: 10, shadowColor: colors.ink, shadowOpacity: 0.025, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 1 }, historyScore: { width: 42, height: 42, borderRadius: 22, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, historyScoreText: { color: '#59821f', fontSize: 14, fontWeight: '800' }, historyArrow: { color: colors.muted, fontSize: 24 }, deviceNote: { color: '#8a9284', fontSize: 11, lineHeight: 17, marginTop: 17 }
});


const t = StyleSheet.create({
  homeGreetingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 },
  homeGreeting: { color: colors.ink, fontSize: 17, fontWeight: '900', letterSpacing: -.4, textTransform: 'capitalize' },
  homeDate: { color: colors.muted, fontSize: 10, marginTop: 3, textTransform: 'capitalize' },
  homePlanChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 18, backgroundColor: '#edf4e2' },
  homePlanChipText: { color: '#587d2b', fontSize: 8, fontWeight: '900' },
  homeHero: { position: 'relative', overflow: 'hidden', padding: 19, marginBottom: 12, borderRadius: 26, backgroundColor: colors.ink },
  homeHeroOrnament: { position: 'absolute', width: 180, height: 180, borderRadius: 90, right: -80, top: -80, backgroundColor: '#273522' },
  homeHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  homeHeroBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: '#2b3925' },
  homeHeroBadgeText: { color: '#c5d1bc', fontSize: 7, fontWeight: '900', letterSpacing: .7 },
  homeHeroGlyph: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#2b3925' },
  homeHeroTitle: { color: colors.white, fontSize: 28, lineHeight: 31, fontWeight: '900', letterSpacing: -1.1, marginTop: 14 },
  homeHeroBody: { color: '#c4cebd', fontSize: 10, lineHeight: 16, marginTop: 7, maxWidth: 290 },
  homeHeroStats: { flexDirection: 'row', alignItems: 'center', marginTop: 17, paddingVertical: 13, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#394438' },
  homeHeroStat: { flex: 1 },
  homeHeroStatValue: { color: colors.green, fontSize: 20, fontWeight: '900' },
  homeHeroStatLabel: { color: '#aab5a3', fontSize: 6, fontWeight: '900', letterSpacing: .5, marginTop: 2 },
  homeHeroDivider: { width: 1, height: 27, backgroundColor: '#394438', marginHorizontal: 9 },
  homeHeroCta: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, marginTop: 13, borderRadius: 13, backgroundColor: colors.green },
  homeHeroCtaText: { color: colors.ink, fontSize: 10, fontWeight: '900' },
  homeFocusCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, marginBottom: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  homeFocusIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#edf4e2' },
  homeFocusEyebrow: { color: colors.muted, fontSize: 6, fontWeight: '900', letterSpacing: .55 },
  homeFocusTitle: { color: colors.ink, fontSize: 10, fontWeight: '900', marginTop: 3 },
  homeFocusBody: { color: colors.muted, fontSize: 8, lineHeight: 12, marginTop: 3 },
  homeQuickHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
  homeQuickTitle: { color: colors.ink, fontSize: 16, fontWeight: '900', letterSpacing: -.3 },
  homeQuickHint: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .7 },
  homeQuickGrid: { flexDirection: 'row', gap: 10, marginBottom: 19 },
  homeQuickCardPrimary: { position: 'relative', flex: 1, minHeight: 132, padding: 13, borderRadius: 19, backgroundColor: colors.green },
  homeQuickIconPrimary: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#d2f58f', marginBottom: 10 },
  homeQuickCard: { position: 'relative', flex: 1, minHeight: 132, padding: 13, borderRadius: 19, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  homeQuickIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#edf4e2', marginBottom: 10 },
  homeQuickCardTitle: { color: colors.ink, fontSize: 11, fontWeight: '900' },
  homeQuickCardBody: { color: colors.muted, fontSize: 8, lineHeight: 12, marginTop: 4, paddingRight: 9 },
  homeQuickArrow: { position: 'absolute', top: 14, right: 12 },
  proHero: { padding: 19, marginBottom: 13, borderRadius: 25, backgroundColor: colors.ink },
  proHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  proMark: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#2b3925' },
  proStatusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: '#2b3925' },
  proStatusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  proStatusText: { color: colors.green, fontSize: 7, fontWeight: '900', letterSpacing: .7 },
  proHeroTitle: { color: colors.white, fontSize: 22, lineHeight: 27, fontWeight: '900', letterSpacing: -.6, marginTop: 15 },
  proHeroBody: { color: '#c4cebd', fontSize: 10, lineHeight: 16, marginTop: 6 },
  proPriceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 6, marginTop: 16 },
  proPrice: { color: colors.green, fontSize: 27, fontWeight: '900', letterSpacing: -.7 },
  proPricePeriod: { color: '#aab5a3', fontSize: 8 },
  proDivider: { height: 1, backgroundColor: '#394438', marginVertical: 13 },
  proBenefit: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  proBenefitText: { color: '#e7ece2', fontSize: 9, flex: 1 },
  proPaymentCard: { padding: 16, marginBottom: 12, borderRadius: 21, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  proPaymentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  proSectionTitle: { color: colors.ink, fontSize: 14, fontWeight: '900' },
  proSectionHint: { color: colors.muted, fontSize: 8, marginTop: 4 },
  proLock: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#edf4e2' },
  walletMethods: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  walletBadge: { minHeight: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 8, borderRadius: 9, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fafbf8' },
  walletApple: { color: colors.ink, fontSize: 8, fontWeight: '900' },
  walletGoogle: { color: '#4285f4', fontSize: 10, fontWeight: '900' },
  walletMethodText: { color: '#697365', fontSize: 7, fontWeight: '800' },
  proFinePrint: { color: colors.muted, fontSize: 8, lineHeight: 13, marginTop: 9 },
  proNotice: { padding: 11, marginTop: 11, borderRadius: 12, backgroundColor: '#f5f0df' },
  proNoticeText: { color: '#765a21', fontSize: 9, lineHeight: 13 },
  proNoticeLink: { color: '#765a21', fontSize: 9, fontWeight: '900', marginTop: 5 },
  proPayButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 13, marginTop: 15, borderRadius: 14, backgroundColor: colors.green },
  proPayButtonText: { flex: 1, color: colors.ink, fontSize: 10, fontWeight: '900' },
  proPendingActions: { marginTop: 2 },
  proReopenButton: { alignItems: 'center', padding: 10, marginTop: 5 },
  proReopenText: { color: '#5e8b1c', fontSize: 9, fontWeight: '800' },
  proConsentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 13 },
  proCheckbox: { width: 17, height: 17, alignItems: 'center', justifyContent: 'center', marginTop: 1, borderRadius: 5, borderWidth: 1, borderColor: '#cbd3c4' },
  proCheckboxOn: { borderColor: colors.green, backgroundColor: colors.green },
  proConsentText: { flex: 1, color: '#5d6658', fontSize: 8, lineHeight: 13 },
  proLegalLinks: { flexDirection: 'row', gap: 16, marginTop: 12 },
  proLegalLink: { color: '#5e8b1c', fontSize: 8, fontWeight: '800' },
  proTestNotice: { padding: 9, marginTop: 11, borderRadius: 10, backgroundColor: '#f5f0df' },
  proTestNoticeText: { color: '#765a21', fontSize: 8, fontWeight: '800' },
  proPaymentMessage: { padding: 10, marginTop: 11, borderRadius: 11, backgroundColor: '#edf4e2' },
  proPaymentMessageText: { color: '#52683c', fontSize: 9, lineHeight: 14 },
  proActive: { flexDirection: 'row', alignItems: 'center', gap: 7, padding: 11, marginTop: 12, borderRadius: 12, backgroundColor: '#edf4e2' },
  proActiveText: { flex: 1, color: '#52683c', fontSize: 8, lineHeight: 12 },
  proReference: { color: colors.muted, fontSize: 7, textAlign: 'center', marginTop: 9 },
  proPolicyNote: { color: colors.muted, fontSize: 8, lineHeight: 13, paddingHorizontal: 2, marginBottom: 12 },
  restoreStoreButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10, marginTop: 6, borderRadius: 12, backgroundColor: '#f5f7f2' },
  restoreStoreText: { color: '#5e8b1c', fontSize: 8, fontWeight: '800' },
  proUsdNote: { color: '#aab5a3', fontSize: 7, lineHeight: 11, marginTop: 13 },
  planSectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 9, marginBottom: 11 },
  planSectionTitle: { color: colors.ink, fontSize: 16, fontWeight: '900', letterSpacing: -.3 },
  planSectionHint: { color: colors.muted, fontSize: 8, marginTop: 3 },
  planCompareBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 14, backgroundColor: '#edf4e2' },
  planCompareBadgeText: { color: '#5e8b1c', fontSize: 6, fontWeight: '900', letterSpacing: .5 },
  planSingleCard: { padding: 15, marginBottom: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  planCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  planEyebrow: { color: colors.muted, fontSize: 6, fontWeight: '900', letterSpacing: .8 },
  planName: { color: colors.ink, fontSize: 16, fontWeight: '900', marginTop: 3 },
  planPriceBox: { alignItems: 'flex-end' },
  planCardPrice: { color: colors.ink, fontSize: 20, fontWeight: '900', letterSpacing: -.5 },
  planCardPeriod: { color: colors.muted, fontSize: 7, marginTop: 1 },
  planDescription: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 9 },
  planTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  planTag: { color: '#5d6856', fontSize: 7, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 11, backgroundColor: '#f2f4ef' },
  planTextAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 11, marginTop: 10, borderTopWidth: 1, borderTopColor: '#edf0e9' },
  planTextActionLabel: { color: '#5e8b1c', fontSize: 9, fontWeight: '900' },
  planBankCard: { overflow: 'hidden', padding: 16, marginBottom: 17, borderRadius: 22, backgroundColor: colors.ink },
  planBankTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  planBankIcon: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#2b3925' },
  planBankLabel: { flex: 1 },
  planEyebrowLight: { color: '#aab5a3', fontSize: 6, fontWeight: '900', letterSpacing: .8 },
  planBankName: { color: colors.white, fontSize: 15, fontWeight: '900', marginTop: 3 },
  planComingBadge: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, backgroundColor: '#3a3927' },
  planComingText: { color: '#e7c879', fontSize: 7, fontWeight: '900', letterSpacing: .6 },
  planBankPriceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 14 },
  planBankPrice: { color: colors.green, fontSize: 25, fontWeight: '900', letterSpacing: -.6 },
  planBankPeriod: { color: '#aab5a3', fontSize: 8 },
  planBankBody: { color: '#c4cebd', fontSize: 9, lineHeight: 14, marginTop: 5 },
  planBankDivider: { height: 1, backgroundColor: '#394438', marginVertical: 12 },
  planFutureFeature: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 8 },
  planFutureText: { flex: 1, color: '#e7ece2', fontSize: 8, lineHeight: 12 },
  planDemoNotice: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, padding: 10, marginTop: 14, borderRadius: 12, backgroundColor: '#343426' },
  planDemoText: { flex: 1, color: '#e1d9bf', fontSize: 7, lineHeight: 11 },
  planDemoButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginTop: 11, borderRadius: 12, backgroundColor: colors.green },
  planDemoButtonText: { color: colors.ink, fontSize: 9, fontWeight: '900' },
  planFeatureHeading: { marginBottom: 10 },
  planFeatureGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 13 },
  planFeatureCard: { width: '48%', minHeight: 125, padding: 11, borderRadius: 17, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  planFeatureIcon: { width: 31, height: 31, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#edf4e2', marginBottom: 8 },
  planFeatureTitle: { color: colors.ink, fontSize: 9, fontWeight: '900' },
  planFeatureBody: { color: colors.muted, fontSize: 7, lineHeight: 11, marginTop: 4 },
  scanFormCard: { padding: 17, marginBottom: 18, borderRadius: 23, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  scanFormHeading: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  scanFormIcon: { width: 41, height: 41, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' },
  scanFormTitle: { color: colors.ink, fontSize: 14, fontWeight: '900' },
  scanFormSubtitle: { color: colors.muted, fontSize: 9, marginTop: 3 },
  scanPublicBadge: { paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: '#f1f3ee' },
  scanPublicBadgeText: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .6 },
  scanUrlField: { height: 54, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, borderRadius: 14, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fafbf8' },
  scanUrlFieldActive: { borderColor: '#bdd48c', backgroundColor: '#fcfdf9' },
  scanUrlInput: { flex: 1, minWidth: 0, height: '100%', padding: 0, color: colors.ink, fontSize: 12 },
  scanClear: { color: '#648f22', fontSize: 9, fontWeight: '800' },
  scanFieldHint: { color: colors.muted, fontSize: 9, marginTop: 8, marginLeft: 2 },
  scanDetected: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 9, marginLeft: 2 },
  scanDetectedText: { flexShrink: 1, color: colors.ink, fontSize: 9, fontWeight: '800' },
  scanProtocol: { flex: 1, color: colors.muted, fontSize: 8, textAlign: 'right' },
  scanSubmit: { minHeight: 51, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 15, marginTop: 14, borderRadius: 13, backgroundColor: colors.green },
  scanSubmitText: { color: colors.ink, fontSize: 12, fontWeight: '900' },
  scanPrivacy: { flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 12, paddingHorizontal: 1 },
  scanPrivacyText: { flex: 1, color: colors.muted, fontSize: 9, lineHeight: 14 },
  scanExamplesHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 9 },
  scanExamplesTitle: { color: colors.ink, fontSize: 13, fontWeight: '900' },
  scanExamplesHint: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .8 },
  scanExamples: { flexDirection: 'row', gap: 9, marginBottom: 13 },
  scanExampleCard: { flex: 1, minWidth: 0, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  scanExampleIcon: { width: 30, height: 30, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' },
  scanExampleTitle: { color: colors.ink, fontSize: 9, fontWeight: '900' },
  scanExampleSubtitle: { color: colors.muted, fontSize: 7, marginTop: 3 },
  scanRecent: { minHeight: 57, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, marginBottom: 10, borderRadius: 15, backgroundColor: '#edf2e7' },
  scanRecentIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  scanRecentEyebrow: { color: colors.muted, fontSize: 6, fontWeight: '900', letterSpacing: .5 },
  scanRecentTitle: { color: colors.ink, fontSize: 10, fontWeight: '800', marginTop: 3 },
  scanLoading: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, marginTop: 14, borderRadius: 17, backgroundColor: '#edf2e7' },
  scanLoadingIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.white },
  scanLoadingTitle: { color: colors.ink, fontSize: 11, fontWeight: '900' },
  scanLoadingBody: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 3 },
  historyOverview: { padding: 19, marginBottom: 14, borderRadius: 24, backgroundColor: colors.ink },
  historyOverviewTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  historyOverline: { color: '#aab5a3', fontSize: 8, fontWeight: '900', letterSpacing: 1.2 },
  historyOverviewTitle: { color: colors.white, fontSize: 22, fontWeight: '900', letterSpacing: -.5, marginTop: 5 },
  historyOverviewIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#2b3925', alignItems: 'center', justifyContent: 'center' },
  historyMetrics: { flexDirection: 'row', alignItems: 'center', marginTop: 17, paddingVertical: 13, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#394438' },
  historyMetric: { flex: 1 },
  historyMetricDivider: { width: 1, height: 31, backgroundColor: '#394438', marginHorizontal: 13 },
  historyMetricValue: { color: colors.green, fontSize: 23, fontWeight: '900', letterSpacing: -.5 },
  historyMetricDenom: { color: '#aab5a3', fontSize: 10, fontWeight: '700' },
  historyMetricLabel: { color: '#aab5a3', fontSize: 7, fontWeight: '900', letterSpacing: .7, marginTop: 3 },
  historyOverviewHint: { color: '#c4cebd', fontSize: 10, lineHeight: 15, marginTop: 11 },
  historySearchWrap: { height: 53, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, marginBottom: 11, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  historySearchInput: { flex: 1, height: '100%', padding: 0, color: colors.ink, fontSize: 12 },
  historyClear: { color: '#648f22', fontSize: 10, fontWeight: '800' },
  historyFilters: { gap: 7, paddingBottom: 14 },
  historyFilter: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  historyFilterActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  historyFilterText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  historyFilterTextActive: { color: colors.white },
  historyListHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 5, marginBottom: 11 },
  historyListTitle: { color: colors.ink, fontSize: 17, fontWeight: '900', letterSpacing: -.3 },
  historyListMeta: { color: colors.muted, fontSize: 9 },
  historyCard: { padding: 15, marginBottom: 11, borderRadius: 21, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  historyCardMain: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  historyScoreRing: { width: 51, height: 51, borderRadius: 18, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' },
  historyScoreRingMixed: { backgroundColor: '#f5f0df' },
  historyScoreRingLow: { backgroundColor: '#fff0ed' },
  historyScoreNumber: { color: '#59821f', fontSize: 17, lineHeight: 19, fontWeight: '900' },
  historyScoreNumberLow: { color: colors.red },
  historyScoreCaption: { color: colors.muted, fontSize: 6, fontWeight: '900', letterSpacing: .7, marginTop: 1 },
  historyCardInfo: { flex: 1, minWidth: 0 },
  historyCardMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 },
  historyDate: { color: colors.muted, fontSize: 9, fontWeight: '700' },
  historyStatusDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#7caf2b', marginLeft: 2 },
  historyStatusDotMixed: { backgroundColor: '#b08a2b' },
  historyStatusDotLow: { backgroundColor: colors.red },
  historyStatus: { color: colors.muted, fontSize: 8, fontWeight: '700' },
  historyCardTitle: { color: colors.ink, fontSize: 13, lineHeight: 17, fontWeight: '900' },
  historyHost: { color: colors.muted, fontSize: 10, marginTop: 2 },
  historyProgressTrack: { height: 4, marginTop: 13, overflow: 'hidden', borderRadius: 3, backgroundColor: '#edf0e9' },
  historyProgressFill: { height: '100%', borderRadius: 3, backgroundColor: '#87b936' },
  historyProgressFillMixed: { backgroundColor: '#c09a3c' },
  historyProgressFillLow: { backgroundColor: colors.red },
  historyVerdict: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 9 },
  historyCardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#edf0e9' },
  historyDetailCounts: { flex: 1, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  historyDetailText: { color: colors.muted, fontSize: 8, fontWeight: '600' },
  historyFooterDivider: { width: 1, height: 12, backgroundColor: colors.line, marginHorizontal: 2 },
  historyPlannerButton: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10, backgroundColor: '#edf4e2' },
  historyPlannerButtonAdded: { backgroundColor: '#f1f2ef' },
  historyPlannerText: { color: '#52771d', fontSize: 9, fontWeight: '900' },
  historyPlannerTextAdded: { color: colors.muted },
  historyEmpty: { alignItems: 'flex-start', padding: 20, borderRadius: 22, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white },
  historyEmptyIcon: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#edf4e2', marginBottom: 14 },
  historyEmptyTitle: { color: colors.ink, fontSize: 16, fontWeight: '900', letterSpacing: -.3 },
  historyEmptyBody: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 6 },
  historyEmptyCta: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, marginTop: 16, borderRadius: 12, backgroundColor: colors.green, alignSelf: 'stretch' },
  historyEmptyCtaText: { color: colors.ink, fontSize: 11, fontWeight: '900' },
  plannerHero: { padding: 19, marginBottom: 17, borderRadius: 24, backgroundColor: colors.ink },
  plannerHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  plannerHeroIcon: { width: 39, height: 39, borderRadius: 14, backgroundColor: '#2b3925', alignItems: 'center', justifyContent: 'center' },
  plannerProBadge: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 16, backgroundColor: '#2b3925' },
  plannerProBadgeText: { color: colors.green, fontSize: 8, fontWeight: '900', letterSpacing: .8 },
  plannerHeroTitle: { color: colors.white, fontSize: 21, lineHeight: 26, fontWeight: '900', letterSpacing: -.55 },
  plannerHeroBody: { color: '#c4cebd', fontSize: 11, lineHeight: 17, marginTop: 7 },
  plannerStats: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, paddingVertical: 13, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#394438' },
  plannerStat: { flex: 1, alignItems: 'center' },
  plannerStatValue: { color: colors.green, fontSize: 20, fontWeight: '900' },
  plannerStatLabel: { color: '#aab5a3', fontSize: 7, fontWeight: '900', letterSpacing: .8, marginTop: 3 },
  plannerStatDivider: { width: 1, height: 27, backgroundColor: '#394438' },
  plannerHeroAction: { minHeight: 43, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 13, marginTop: 14, borderRadius: 13, backgroundColor: colors.green },
  plannerHeroActionText: { color: colors.ink, fontSize: 11, fontWeight: '900' },
  plannerOverdueNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 13, borderRadius: 14, backgroundColor: '#f5f0df' },
  plannerOverdueText: { color: '#765a21', fontSize: 10, fontWeight: '700' },
  plannerSearch: { minHeight: 49, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 13, marginBottom: 10, borderRadius: 15, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerSearchInput: { flex: 1, height: 47, color: colors.ink, fontSize: 12 },
  plannerSearchClear: { color: colors.muted, fontSize: 23, lineHeight: 27, paddingHorizontal: 4 },
  plannerFilters: { gap: 7, paddingBottom: 15 },
  plannerFilter: { minHeight: 35, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerFilterActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  plannerFilterText: { color: colors.muted, fontSize: 9, fontWeight: '800' },
  plannerFilterTextActive: { color: colors.white },
  plannerFilterCount: { minWidth: 16, textAlign: 'center', color: '#76816e', fontSize: 8, fontWeight: '900' },
  plannerFilterCountActive: { color: colors.green },
  plannerListHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  plannerCard: { padding: 15, marginBottom: 11, borderRadius: 21, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerCardTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  plannerServiceMark: { width: 37, height: 37, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' },
  plannerDomain: { color: colors.muted, fontSize: 9, fontWeight: '800' },
  plannerScore: { color: '#718064', fontSize: 7, fontWeight: '900', letterSpacing: .55, marginTop: 3 },
  plannerBadge: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 6, fontSize: 8, fontWeight: '900' },
  plannerBadgeOpen: { color: '#557d20', backgroundColor: '#edf4e2' },
  plannerBadgeBought: { color: '#557d20', backgroundColor: '#e6efd8' },
  plannerBadgeRejected: { color: '#737b70', backgroundColor: '#f0f2ed' },
  plannerBadgeOverdue: { color: '#805d1d', backgroundColor: '#f5f0df' },
  plannerTitle: { color: colors.ink, fontSize: 17, lineHeight: 22, fontWeight: '900', letterSpacing: -.25, marginTop: 13 },
  plannerScoreTrack: { height: 4, overflow: 'hidden', marginTop: 10, borderRadius: 4, backgroundColor: '#edf0e9' },
  plannerScoreFill: { height: '100%', borderRadius: 4, backgroundColor: '#a8d766' },
  plannerSource: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingVertical: 7 },
  plannerSourceText: { color: '#628c2d', fontSize: 9, fontWeight: '800' },
  plannerNoteBox: { padding: 11, marginTop: 5, borderRadius: 13, backgroundColor: '#f6f7f3' },
  plannerNoteLabel: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .8 },
  plannerNote: { color: '#485342', fontSize: 10, lineHeight: 16, marginTop: 4 },
  plannerDueRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, marginTop: 9, borderRadius: 11, backgroundColor: '#eff4e8' },
  plannerDueRowOverdue: { backgroundColor: '#f5f0df' },
  plannerDueText: { color: '#557d20', fontSize: 9, fontWeight: '800' },
  plannerDueTextOverdue: { color: '#805d1d' },
  plannerNoDate: { color: colors.muted, fontSize: 9, marginTop: 10 },
  plannerEdit: { padding: 12, marginTop: 12, borderRadius: 15, backgroundColor: '#f6f7f3' },
  plannerEditLabel: { color: colors.muted, fontSize: 7, fontWeight: '900', letterSpacing: .8, marginBottom: 6 },
  plannerNoteInput: { minHeight: 68, textAlignVertical: 'top', padding: 10, marginBottom: 11, borderWidth: 1, borderColor: colors.line, borderRadius: 11, color: colors.ink, backgroundColor: colors.white, fontSize: 11 },
  plannerDateInput: { height: 42, paddingHorizontal: 10, marginBottom: 3, borderWidth: 1, borderColor: colors.line, borderRadius: 11, color: colors.ink, backgroundColor: colors.white, fontSize: 11 },
  plannerEditActions: { flexDirection: 'row', gap: 7, marginTop: 9 },
  plannerSaveButton: { flex: 1, minHeight: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.green },
  plannerSaveText: { color: colors.ink, fontSize: 10, fontWeight: '900' },
  plannerCancelButton: { minHeight: 39, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 11, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerCancelText: { color: colors.muted, fontSize: 9, fontWeight: '800' },
  plannerCardActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  plannerCompleteButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.green },
  plannerCompleteText: { color: colors.ink, fontSize: 10, fontWeight: '900' },
  plannerDeclineButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#f4f5f1', borderWidth: 1, borderColor: colors.line },
  plannerDeclineText: { color: colors.muted, fontSize: 10, fontWeight: '800' },
  plannerReopenButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#edf4e2' },
  plannerReopenText: { color: '#557d20', fontSize: 10, fontWeight: '900' },
  plannerUtilityActions: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 10, marginTop: 9, borderTopWidth: 1, borderTopColor: '#eef0eb' },
  plannerUtilityButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 5, paddingRight: 5 },
  plannerUtilityText: { color: colors.muted, fontSize: 8, fontWeight: '700' },
  plannerSnoozeText: { color: '#628c2d', fontSize: 8, fontWeight: '800' },
  plannerDeleteButton: { marginLeft: 'auto', paddingVertical: 5, paddingHorizontal: 4 },
  plannerDeleteText: { color: '#a14d42', fontSize: 8, fontWeight: '800' },
  plannerEmpty: { alignItems: 'flex-start', padding: 19, borderRadius: 20, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  plannerEmptyIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 15, backgroundColor: '#edf4e2' },
  plannerEmptyTitle: { color: colors.ink, fontSize: 15, fontWeight: '900' },
  plannerEmptyBody: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 6 },
  plannerEmptyAction: { minHeight: 40, position: 'relative', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', paddingHorizontal: 32, marginTop: 15, borderRadius: 11, backgroundColor: colors.green },
  plannerEmptyActionText: { color: colors.ink, fontSize: 10, fontWeight: '900', textAlign: 'center' },
  plannerEmptyActionArrow: { position: 'absolute', right: 12 },
  plannerEmptyFilter: { alignItems: 'center', padding: 20, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  savingsHero: { backgroundColor: colors.ink, borderRadius: 24, padding: 20, marginTop: 18, marginBottom: 14 },
  savingsHeroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 23 },
  savingsLive: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, paddingVertical: 7, paddingHorizontal: 10, backgroundColor: '#293326' },
  savingsLiveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green },
  savingsLiveText: { color: '#dce8d0', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  savingsHeroIcon: { width: 35, height: 35, borderRadius: 12, backgroundColor: '#293326', alignItems: 'center', justifyContent: 'center' },
  savingsHeroLabel: { color: '#a9b3a3', fontSize: 10, fontWeight: '800', letterSpacing: 1.4 },
  savingsHeroValue: { color: colors.white, fontSize: 38, fontWeight: '800', letterSpacing: -1.5, marginTop: 5 },
  savingsHeroFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 19 },
  savingsHeroNote: { color: '#b6c0b0', fontSize: 12, flexShrink: 1 },
  savingsYearPill: { backgroundColor: '#293326', borderRadius: 14, paddingVertical: 9, paddingHorizontal: 12, alignItems: 'flex-end' },
  savingsYearLabel: { color: '#a9b3a3', fontSize: 8, fontWeight: '800', letterSpacing: 1 },
  savingsYearValue: { color: colors.green, fontSize: 13, fontWeight: '800', marginTop: 2 },
  savingsChartCard: { backgroundColor: colors.white, borderRadius: 23, padding: 18, marginBottom: 20, borderWidth: 1, borderColor: colors.line },
  savingsCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  savingsCardTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  savingsCardSubtitle: { color: colors.muted, fontSize: 11, marginTop: 4 },
  savingsChartBadge: { backgroundColor: '#eff4e8', borderRadius: 10, paddingVertical: 7, paddingHorizontal: 9 },
  savingsChartBadgeText: { color: '#607344', fontSize: 8, fontWeight: '800', letterSpacing: .65 },
  savingsPeriodSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 17, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, backgroundColor: '#f4f7ef' },
  savingsPeriodLabel: { color: colors.muted, fontSize: 8, fontWeight: '900', letterSpacing: 1 },
  savingsPeriodValue: { color: colors.ink, fontSize: 23, fontWeight: '900', letterSpacing: -.7, marginTop: 3 },
  savingsPeriodMark: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#e5efd9', alignItems: 'center', justifyContent: 'center' },
  savingsChartWrap: { marginTop: 12, marginHorizontal: -4 },
  savingsChartLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 5, marginTop: -1 },
  savingsChartLabelCell: { flex: 1, alignItems: 'center', minHeight: 21 },
  savingsCurrentMonthDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.green, marginTop: 3 },
  savingsMonthLabel: { color: colors.muted, fontSize: 9, fontWeight: '600', textTransform: 'capitalize' },
  savingsMonthCurrent: { color: colors.ink, fontWeight: '900' },
  savingsChartEmpty: { paddingVertical: 22 },
  savingsChartEmptyTitle: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  savingsChartEmptyText: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 5 },
  savingsBreakdownCaption: { color: colors.muted, fontSize: 10, marginTop: 4 },
  savingsBreakdownCard: { backgroundColor: colors.white, borderRadius: 22, padding: 16, marginTop: 10, marginBottom: 22, borderWidth: 1, borderColor: colors.line },
  savingsBreakdownTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  savingsBreakdownEyebrow: { color: colors.muted, fontSize: 8, fontWeight: '900', letterSpacing: .8 },
  savingsBreakdownTotal: { color: colors.ink, fontSize: 22, fontWeight: '900', letterSpacing: -.5, marginTop: 4 },
  savingsBreakdownIcon: { width: 35, height: 35, borderRadius: 12, backgroundColor: '#eff4e8', alignItems: 'center', justifyContent: 'center' },
  savingsStack: { height: 9, flexDirection: 'row', gap: 3, overflow: 'hidden', borderRadius: 8, marginTop: 15 },
  savingsStackSegment: { minWidth: 3, borderRadius: 7 },
  savingsOutcomeList: { marginTop: 6 },
  savingsOutcomeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#eef0eb' },
  savingsOutcomeDot: { width: 9, height: 9, borderRadius: 5 },
  savingsBreakdownTitle: { color: colors.ink, fontSize: 11, fontWeight: '800' },
  savingsOutcomeValue: { width: 92, alignItems: 'flex-end', justifyContent: 'center' },
  savingsOutcomeShare: { color: '#6b7a60', fontSize: 9, lineHeight: 12, fontWeight: '800', textAlign: 'right', marginBottom: 2 },
  savingsBreakdownAmount: { color: colors.ink, fontSize: 11, fontWeight: '800' },
  savingsBreakdownCount: { color: colors.muted, fontSize: 9, marginTop: 3 },
  savingsRecordsHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 },
  savingsRecordsSubtitle: { color: colors.muted, fontSize: 11, marginTop: 4 },
  savingsFilters: { gap: 7, paddingBottom: 12 },
  savingsFilter: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  savingsFilterActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  savingsFilterText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  savingsFilterTextActive: { color: colors.white },
  savingsEntryName: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  savingsNoFilter: { padding: 18, alignItems: 'center', borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  savingsNoFilterTitle: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  savingsNoFilterText: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 5 },
  savingsStartCard: { borderRadius: 22, padding: 19, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, marginTop: 2 },
  savingsStartTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  savingsStartIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' },
  savingsStartBadge: { paddingVertical: 7, paddingHorizontal: 9, borderRadius: 10, backgroundColor: '#f3f5ef' },
  savingsStartBadgeText: { color: '#697365', fontSize: 8, fontWeight: '800', letterSpacing: .9 },
  savingsStartTitle: { color: colors.ink, fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -.35 },
  savingsStartText: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 8 },
  savingsStartButton: { minHeight: 48, marginTop: 17, paddingHorizontal: 15, borderRadius: 14, backgroundColor: colors.green, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  savingsStartButtonText: { color: colors.ink, fontSize: 13, fontWeight: '800' },
  savingsStartFootnote: { color: colors.muted, fontSize: 9, lineHeight: 14, textAlign: 'center', marginTop: 11 },
  savingsInsight: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 13, marginTop: 14, marginBottom: 10, borderRadius: 15, backgroundColor: '#edf3e5' },
  savingsInsightText: { flex: 1, color: '#53634a', fontSize: 11, lineHeight: 17 },
  savingsMetrics: { flexDirection: 'row', gap: 10, marginBottom: 4 },
  savingsMetric: { flex: 1, minHeight: 100, justifyContent: 'space-between', padding: 15, borderRadius: 17, backgroundColor: '#eaf3de' },
  savingsMetricDark: { backgroundColor: colors.ink },
  savingsMetricLabel: { color: '#64705e', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  savingsMetricValue: { color: colors.ink, fontSize: 23, fontWeight: '800', letterSpacing: -0.7 },
  savingsMetricValueDark: { color: colors.green },
  savingsRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, marginBottom: 8, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14 },
  savingsIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' },
  savingsAmount: { color: colors.ink, fontSize: 13, fontWeight: '800' },
});





const regionStyles = StyleSheet.create({ card: { marginTop: 0, marginBottom: 14, padding: 16, borderWidth: 1, borderColor: colors.line, borderRadius: 22, backgroundColor: colors.white }, header: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 19 }, headerIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#edf4e2', alignItems: 'center', justifyContent: 'center' }, headerTitle: { color: colors.ink, fontSize: 14, fontWeight: '900' }, headerNote: { color: colors.muted, fontSize: 9, marginTop: 3 }, label: { color: colors.muted, fontSize: 8, fontWeight: '900', letterSpacing: 1.1, marginBottom: 8 }, selectedCountry: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 11, borderWidth: 1, borderColor: colors.line, borderRadius: 15, backgroundColor: '#fafbf8' }, selectedCode: { width: 38, height: 38, textAlign: 'center', textAlignVertical: 'center', overflow: 'hidden', borderRadius: 12, backgroundColor: '#edf4e2', color: '#527b20', fontSize: 10, fontWeight: '900' }, selectedName: { color: colors.ink, fontSize: 12, fontWeight: '800' }, selectedCurrency: { color: colors.muted, fontSize: 9, marginTop: 3 }, chevron: { color: '#638a2f', fontSize: 20, fontWeight: '800', paddingHorizontal: 5 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 9 }, option: { width: '48%', minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: '#fafbf8' }, selected: { borderColor: '#91bd51', backgroundColor: '#eff7e5' }, code: { width: 26, height: 24, overflow: 'hidden', textAlign: 'center', textAlignVertical: 'center', borderRadius: 7, backgroundColor: '#edf0e8', color: '#586251', fontSize: 8, fontWeight: '900' }, codeSelected: { color: '#507725' }, name: { flex: 1, color: '#384133', fontSize: 9, fontWeight: '700' }, separator: { height: 1, backgroundColor: colors.line, marginVertical: 17 }, localeHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 }, localeCurrent: { color: colors.muted, fontSize: 9, marginTop: -3 }, exampleValue: { color: colors.ink, fontSize: 12, fontWeight: '900' }, localeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, localeOption: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: '#fafbf8' }, localeText: { color: '#586251', fontSize: 9, fontWeight: '700' }, note: { marginTop: 13, color: colors.muted, fontSize: 9, lineHeight: 14 } });
