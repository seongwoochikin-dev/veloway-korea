FROM node:22-alpine AS build
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/domain/package.json packages/domain/package.json
COPY services/routing-gateway/package.json services/routing-gateway/package.json
RUN corepack enable && pnpm install --frozen-lockfile
COPY packages/domain packages/domain
COPY services/routing-gateway services/routing-gateway
RUN pnpm --filter @veloway/domain build && pnpm --filter @veloway/routing-gateway build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/domain ./packages/domain
COPY --from=build /app/services/routing-gateway ./services/routing-gateway
USER node
CMD ["node", "services/routing-gateway/dist/index.js"]
