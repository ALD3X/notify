# À construire depuis la racine du dépôt : docker build -f apps/api/Dockerfile .
FROM node:24-alpine AS build
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Sans corepack : les images Node récentes ne le fournissent plus
RUN npm install -g "$(node -p 'require("./package.json").packageManager')"
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api
COPY apps/api apps/api
# deploy rassemble dans un dossier les dépendances utiles en production
RUN pnpm --filter api build && pnpm --filter api deploy --prod /prod

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /prod/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY apps/api/package.json ./
COPY apps/api/migrations ./migrations
USER node
EXPOSE 3100
CMD ["node", "dist/main.js"]
