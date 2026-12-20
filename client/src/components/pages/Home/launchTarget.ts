const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
let handled = '';
export function launchTarget() {
  const params = new URLSearchParams(location.search);
  const start =
    new URLSearchParams(window.Telegram?.WebApp?.initData ?? '').get('start_param') ||
    params.get('tgWebAppStartParam');
  for (const [prefix, key] of [
    ['game', 'invite'],
    ['plan', 'plan'],
  ] as const) {
    const id = params.get(key) || (start?.startsWith(prefix + '_') ? start.slice(prefix.length + 1) : null);
    if (id && uuid.test(id) && handled !== id) return { key, id };
  }
  return null;
}
export function clearTarget(id: string) {
  handled = id;
  const url = new URL(location.href);
  for (const key of ['invite', 'plan', 'tgWebAppStartParam']) url.searchParams.delete(key);
  history.replaceState(history.state, '', url);
}
