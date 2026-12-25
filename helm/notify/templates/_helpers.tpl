{{/*
Ces modèles reçoivent (dict "root" $ "name" "api" ...) :
le contexte du chart et le nom du composant.
*/}}

{{- define "notify.selector" -}}
app.kubernetes.io/name: notify-{{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end }}

{{- define "notify.labels" -}}
{{ include "notify.selector" . }}
app.kubernetes.io/version: {{ .root.Values.image.tag | quote }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{- end }}

{{- define "notify.image" -}}
{{ .root.Values.image.registry }}/notify-{{ .name }}:{{ .root.Values.image.tag }}
{{- end }}

{{/* Droits minimaux, identiques pour tous les pods. */}}
{{- define "notify.podSpec" -}}
automountServiceAccountToken: false
{{- with .root.Values.image.pullSecret }}
imagePullSecrets:
  - name: {{ . }}
{{- end }}
securityContext:
  runAsNonRoot: true
  runAsUser: 1000
  runAsGroup: 1000
  fsGroup: 1000
  seccompProfile:
    type: RuntimeDefault
{{- end }}

{{- define "notify.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end }}

{{- define "notify.service" -}}
apiVersion: v1
kind: Service
metadata:
  name: {{ .root.Release.Name }}-{{ .name }}
  labels:
    {{- include "notify.labels" . | nindent 4 }}
spec:
  selector:
    {{- include "notify.selector" . | nindent 4 }}
  ports:
    - name: http
      port: {{ .port }}
      targetPort: http
{{- end }}

{{/*
cert-manager crée et renouvelle le certificat dans le secret <nom>-tls.
Chaque chemin est un (dict "path" "/..." "to" "api"), to étant le composant qui répond.
*/}}
{{- define "notify.ingress" -}}
{{- $fullname := printf "%s-%s" .root.Release.Name .name -}}
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: {{ $fullname }}
  labels:
    {{- include "notify.labels" . | nindent 4 }}
  annotations:
    # Des pièces jointes : nginx s'arrête sinon à 1 Mo. Un autre contrôleur ignore cette ligne.
    nginx.ingress.kubernetes.io/proxy-body-size: 8m
    {{- with .root.Values.ingress.clusterIssuer }}
    cert-manager.io/cluster-issuer: {{ . }}
    {{- end }}
spec:
  {{- with .root.Values.ingress.className }}
  ingressClassName: {{ . }}
  {{- end }}
  tls:
    - hosts: [{{ .host | quote }}]
      secretName: {{ $fullname }}-tls
  rules:
    - host: {{ .host | quote }}
      http:
        paths:
          {{- range .paths }}
          - path: {{ .path }}
            pathType: Prefix
            backend:
              service:
                name: {{ $.root.Release.Name }}-{{ .to }}
                port:
                  name: http
          {{- end }}
{{- end }}
