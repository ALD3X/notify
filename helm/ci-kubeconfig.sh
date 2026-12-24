#!/usr/bin/env bash
# Affiche un kubeconfig limité au namespace d'un environnement :
#   ./helm/ci-kubeconfig.sh notify-accp > env/accp/kubeconfig
# helm/secrets.sh s'en sert. Colle aussi son contenu dans le secret KUBECONFIG de
# l'environnement GitHub du même nom.
# Pour révoquer cet accès : kubectl -n notify-accp delete secret github-actions-token
set -euo pipefail
ns=${1:?Usage : ./helm/ci-kubeconfig.sh notify-accp}

kubectl create namespace "$ns" --dry-run=client -o yaml | kubectl apply -f - >&2
kubectl apply -n "$ns" -f - >&2 <<EOF
apiVersion: v1
kind: ServiceAccount
metadata:
  name: github-actions
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: github-actions
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: edit
subjects:
  - kind: ServiceAccount
    name: github-actions
    namespace: $ns
---
apiVersion: v1
kind: Secret
metadata:
  name: github-actions-token
  annotations:
    kubernetes.io/service-account.name: github-actions
type: kubernetes.io/service-account-token
EOF

# Kubernetes remplit le token juste après la création du secret.
token=
for _ in $(seq 20); do
  token=$(kubectl -n "$ns" get secret github-actions-token -o jsonpath='{.data.token}' | base64 -d)
  [ -n "$token" ] && break
  sleep 0.5
done
[ -n "$token" ] || { echo "Kubernetes n'a pas créé le token." >&2; exit 1; }

cluster() { kubectl config view --minify --flatten -o jsonpath="{.clusters[0].cluster.$1}"; }
server=$(cluster server)
case $server in
  *127.0.0.1* | *localhost*)
    echo "Attention : GitHub ne peut pas joindre $server." >&2
    echo "Remplace cette adresse par l'adresse publique du cluster dans le résultat." >&2
    ;;
esac

cat <<EOF
apiVersion: v1
kind: Config
current-context: ci
clusters:
  - name: ci
    cluster:
      server: $server
      certificate-authority-data: $(cluster certificate-authority-data)
contexts:
  - name: ci
    context:
      cluster: ci
      namespace: $ns
      user: github-actions
users:
  - name: github-actions
    user:
      token: $token
EOF
