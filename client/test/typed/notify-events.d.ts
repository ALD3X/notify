// Écrit par notify-types.mjs, d'après les messages du dashboard. Ne pas modifier.
interface NotifyEvents {
  'cart.reminder': {
    channels: 'push';
    data: { articles: NotifyValue };
  };
  'order.shipped': {
    channels: 'email' | 'inbox' | 'push';
    data: { numero: NotifyValue; prénom: NotifyValue };
  };
  'welcome': {
    channels: 'email';
    data: {};
  };
}
