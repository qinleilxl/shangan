FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.js ./
COPY web ./web
COPY sites/shangan/web/src/useQuestionSwipe.ts ./sites/shangan/web/src/
COPY sites/shangan/web/src/questionSwipe.css ./sites/shangan/web/src/
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production APP_MODE=private APP_BIND=0.0.0.0 STATE_DIR=/app/state PORT=4321
RUN mkdir -p /app/state/users /app/data/tarzan-img /app/data/xingce/90-图片 \
    && chown -R node:node /app/state && chmod 700 /app/state /app/state/users
COPY --from=build /app/dist ./dist
COPY server.mjs ./
COPY lib/access.mjs lib/study.mjs lib/core.mjs lib/exam-clock.mjs lib/guidance.mjs lib/walkthroughs.mjs lib/emphasis.mjs lib/figure-guides.json lib/figure-guides.mjs lib/methods.mjs lib/method-catalogue.json lib/ink.mjs ./lib/
COPY sites/shangan/worker/topic-pool.mjs ./sites/shangan/worker/
COPY scripts/account.mjs scripts/backup.mjs ./scripts/
USER node
EXPOSE 4321
CMD ["node", "server.mjs"]
