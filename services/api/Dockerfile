FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/web/package.json ./apps/web/
COPY services/api/package.json ./services/api/
COPY services/payment/package.json ./services/payment/
COPY services/notification/package.json ./services/notification/

RUN npm ci --omit=dev

COPY packages/shared ./packages/shared
COPY services/api ./services/api

RUN cp /app/services/api/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh \
  && sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
  && chmod +x /usr/local/bin/docker-entrypoint.sh

WORKDIR /app/services/api
EXPOSE 3001
ENTRYPOINT ["docker-entrypoint.sh"]
