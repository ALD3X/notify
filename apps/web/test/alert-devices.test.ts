import { beforeEach, expect, test, vi } from 'vitest';
import { deviceName, subscribeToAlerts } from '@/lib/alert-push';

test("reconnaît l'appareil derrière les noms que les navigateurs s'empruntent", () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36';
  expect(deviceName(chrome)).toBe('Chrome sur Windows');
  expect(deviceName(`${chrome} Edg/143.0`)).toBe('Edge sur Windows');
  expect(
    deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1 Version/19.0 Mobile Safari/604.1'),
  ).toBe('Safari sur iPhone');
  expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 15.0; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox sur Mac');
  expect(deviceName('inconnu')).toBe('Navigateur');
});

/** Un navigateur juste assez réel pour s'abonner. */
const old = { unsubscribe: vi.fn(async () => true) };
const pushManager = { getSubscription: vi.fn(), subscribe: vi.fn() };
const register = vi.fn();
const requestPermission = vi.fn();
beforeEach(() => {
  vi.stubGlobal('window', { isSecureContext: true, PushManager: class {} });
  vi.stubGlobal('navigator', { userAgent: 'Firefox Linux', serviceWorker: { register } });
  vi.stubGlobal('Notification', { requestPermission });
  requestPermission.mockResolvedValue('granted');
  register.mockResolvedValue({ active: {}, pushManager });
  pushManager.getSubscription.mockResolvedValue(old);
  pushManager.subscribe.mockResolvedValue({
    toJSON: () => ({ endpoint: 'https://push', keys: { p256dh: 'p', auth: 'a' } }),
  });
});

test("s'abonne avec la clé du dashboard, sans toucher aux push d'essai de Firebase", async () => {
  expect(await subscribeToAlerts('clé')).toEqual({
    name: 'Firefox sur Linux',
    endpoint: 'https://push',
    p256dh: 'p',
    auth: 'a',
  });
  expect(register).toHaveBeenCalledWith('/alerts-sw.js', { scope: '/alerts-push' });
  expect(old.unsubscribe).toHaveBeenCalled();
  expect(pushManager.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey: 'clé',
  });
});

test("explique ce qui empêche un appareil de recevoir les alertes", async () => {
  requestPermission.mockResolvedValue('denied');
  await expect(subscribeToAlerts('clé')).rejects.toThrow(/bloquées pour ce site/);
  vi.stubGlobal('navigator', { userAgent: 'iPhone Safari' });
  vi.stubGlobal('window', { isSecureContext: true });
  await expect(subscribeToAlerts('clé')).rejects.toThrow(/écran d'accueil/);
  vi.stubGlobal('window', { isSecureContext: false });
  await expect(subscribeToAlerts('clé')).rejects.toThrow(/https/);
});
