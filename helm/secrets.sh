#!/usr/bin/env bash
# Envoie dans le cluster les secrets de env/<environnement>/ :
#   ./helm/secrets.sh accp
# À relancer après chaque changement. Aucune valeur ne s'affiche.
set -euo pipefail
cd "$(dirname "$0")/.."

env=${1:-}
case $env in
  accp | prod) ;;
  *) echo "Usage : ./helm/secrets.sh accp|prod" >&2; exit 1 ;;
esac
file=env/$env/api.env
# L'accès propre à cet environnement, et non le contexte kubectl du moment : les secrets
# de prod ne peuvent pas partir vers un autre cluster.
export KUBECONFIG=env/$env/kubeconfig

[ -f "$file" ] || { echo "$file n'existe pas : pars de env/api.env.example." >&2; exit 1; }
[ -s "$KUBECONFIG" ] || {
  echo "$KUBECONFIG est absent ou vide. Pour le créer, avec ton accès au cluster :" >&2
  echo "  ./helm/ci-kubeconfig.sh notify-$env > $KUBECONFIG" >&2
  exit 1
}

value() { sed -n "s/^$1=//p" "$file" | tr -d '\r'; }
for name in DATABASE_URL REDIS_URL SENDGRID_API_KEY ENCRYPTION_KEY; do
  [ -n "$(value $name)" ] || { echo "$name est vide dans $file." >&2; exit 1; }
done

kube() { kubectl --namespace "notify-$env" "$@"; }
current=$(kube get secret notify --ignore-not-found -o jsonpath='{.data.ENCRYPTION_KEY}' | base64 -d)
if [ -n "$current" ] && [ "$current" != "$(value ENCRYPTION_KEY)" ] &&
  [ "$current" != "$(value ENCRYPTION_KEY_OLD)" ]; then
  echo "ENCRYPTION_KEY n'est pas celle du cluster. La remplacer rendrait illisible tout ce qui" >&2
  echo "a été déposé dans le dashboard. Remets l'ancienne dans $file, ou, pour la changer" >&2
  echo "vraiment, mets l'ancienne dans ENCRYPTION_KEY_OLD." >&2
  exit 1
fi

send() {
  kube create secret generic "$@" --dry-run=client -o yaml |
    kube apply --server-side --force-conflicts -f -
}
send notify --from-env-file="$file"
# Facultatif : des clés Firebase en fichiers, une par app, nommées <app>.json
if compgen -G "env/$env/firebase/*.json" > /dev/null; then
  send notify-fcm --from-file="env/$env/firebase"
fi

echo "Secrets à jour dans notify-$env. L'API les lit à son démarrage. Si elle tourne déjà :"
echo "  KUBECONFIG=$KUBECONFIG kubectl rollout restart deployment/notify-api"
