/** L'appel à coller dans l'app pour envoyer ce message. */
export function notifySnippet(event: string, withEmail: boolean, variables: string[]) {
  return [
    'await notify({',
    '  userId: user.id,',
    withEmail && '  email: user.email,',
    `  event: '${event}',`,
    `  idempotencyKey: \`${event}:\${id}\`,`,
    variables.length > 0 && `  data: { ${variables.join(', ')} },`,
    '});',
  ]
    .filter(Boolean)
    .join('\n');
}
