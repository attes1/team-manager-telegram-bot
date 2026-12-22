FROM node:22-alpine

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

COPY src/ ./src/
COPY tsconfig.json ./

RUN mkdir -p /app/data

ENV NODE_ENV=production
# Turns on error reporting; errors are filed under this name
ENV SENTRY_ENVIRONMENT=production

CMD ["node", "--import", "tsx", "--import", "./src/sentry.ts", "src/index.ts"]
