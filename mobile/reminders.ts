// Use only local notification modules. Importing the package barrel also loads
// its remote push-token auto-registration hook, which throws an unsupported
// remote-push warning in Expo Go on Android SDK 53+.
import { setNotificationHandler } from 'expo-notifications/build/NotificationsHandler';
import getAllScheduledNotificationsAsync from 'expo-notifications/build/getAllScheduledNotificationsAsync';
import cancelScheduledNotificationAsync from 'expo-notifications/build/cancelScheduledNotificationAsync';
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications/build/NotificationPermissions';
import scheduleNotificationAsync from 'expo-notifications/build/scheduleNotificationAsync';
import setNotificationChannelAsync from 'expo-notifications/build/setNotificationChannelAsync';
import { SchedulableTriggerInputTypes } from 'expo-notifications/build/Notifications.types';
import { Platform } from 'react-native';

setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type ReminderSubscription = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  nextDate: string;
  status: 'active' | 'paused' | 'cancelled';
  reminderEnabled?: boolean;
  locale?: string;
};

const REMINDER_TAG = 'sift.subscription.reminder';
const DAYS_BEFORE = 3;
let syncQueue: Promise<void> = Promise.resolve();

function localReminderDate(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const chargeDate = new Date(year, month - 1, day, 9, 0, 0, 0);
  if (chargeDate.getFullYear() !== year || chargeDate.getMonth() !== month - 1 || chargeDate.getDate() !== day) return null;
  chargeDate.setDate(chargeDate.getDate() - DAYS_BEFORE);
  return chargeDate;
}

async function reconcile(subscriptions: ReminderSubscription[]) {
  const scheduled = await getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter(notification => notification.content.data?.reminderTag === REMINDER_TAG)
    .map(notification => cancelScheduledNotificationAsync(notification.identifier)));

  const permissions = await getPermissionsAsync();
  if (permissions.status !== 'granted') return;

  const now = Date.now();
  const eligible = subscriptions.filter(item => item.reminderEnabled && item.status === 'active');
  for (const item of eligible) {
    const triggerDate = localReminderDate(item.nextDate);
    // The reminder has already passed, or the charge is overdue; do not send it late.
    if (!triggerDate || triggerDate.getTime() <= now) continue;
    const lang=(item.locale||'uk-UA').split('-')[0];
    const messages:Record<string,{title:string;body:(amount:string,date:string)=>string}>={
      uk:{title:`Списання за підписку «${item.name}» за 3 дні`,body:(amount,date)=>`${amount} · дата списання ${date}`},
      en:{title:`${item.name} renews in 3 days`,body:(amount,date)=>`${amount} · expected charge ${date}`},
      pl:{title:`Odnowienie ${item.name} za 3 dni`,body:(amount,date)=>`${amount} · przewidywana data ${date}`},
      de:{title:`${item.name} verlängert sich in 3 Tagen`,body:(amount,date)=>`${amount} · erwartete Abbuchung ${date}`},
      fr:{title:`Renouvellement de ${item.name} dans 3 jours`,body:(amount,date)=>`${amount} · prélèvement prévu le ${date}`},
      es:{title:`${item.name} se renueva en 3 días`,body:(amount,date)=>`${amount} · próximo cobro ${date}`},
      ja:{title:`${item.name}の更新まであと3日`,body:(amount,date)=>`${amount} · 引き落とし予定日 ${date}`},
    };
    const message=messages[lang]||messages.en!, locale=item.locale||'en-US', amount=new Intl.NumberFormat(locale,{style:'currency',currency:item.currency}).format(item.amount), date=new Date(`${item.nextDate}T12:00:00`).toLocaleDateString(locale,{year:'numeric',month:'short',day:'numeric'});
    await scheduleNotificationAsync({
      content: {
        title: message.title,
        body: message.body(amount,date),
        data: { reminderTag: REMINDER_TAG, subscriptionId: item.id },
      },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: triggerDate },
    });
  }
}

/** Replace only Sift subscription reminders, preserving notifications from other features. */
export function syncSubscriptionReminders(subscriptions: ReminderSubscription[]) {
  syncQueue = syncQueue.catch(() => undefined).then(() => reconcile(subscriptions));
  return syncQueue;
}

/** Call only from the user's first explicit attempt to enable a reminder. */
export async function requestReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await setNotificationChannelAsync('subscription-reminders', {
      name: 'Нагадування про підписки',
      importance: 3,
    });
  }
  let permissions = await getPermissionsAsync();
  if (permissions.status !== 'granted') permissions = await requestPermissionsAsync();
  return permissions.status === 'granted';
}

export { DAYS_BEFORE };
